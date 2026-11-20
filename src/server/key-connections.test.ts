import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { connections } from "@/db/schema";
import { BookingSystemError, type BookingUpdate, type KeyConnector } from "@/lib/booking-systems";
import { listBookingsForHotel } from "./bookings";
import { catchUp, connectWithKey, disconnectHotel, getConnection, sendCodes, takeInHotelMessage } from "./connections";
import { createCreator } from "./creators";
import { InputError } from "./errors";
import { createHotel } from "./hotels";
import { addCreatorToHotel, listLinksForHotel } from "./links";
import { decrypt } from "./secrets";

// The shared part of connecting with a pasted key, tried with a pretend
// booking system that can't make codes: the hotel makes them by hand, and
// each message is checked with the hotel's own secret. It's filed under
// "vayada" only because the hotels table needs a known booking system.

const system = "vayada";
const webhookUrl = (hotelId: string) => `https://creator-links.test/webhooks/${system}/${hotelId}`;

function pretendKeySystem() {
  const state = {
    webhooks: [] as { url: string; secret: string }[],
    bookings: new Map<string, BookingUpdate>(),
  };
  const connector: KeyConnector = {
    key: {
      instructions: "Copy the account ID and the API key from Settings.",
      fields: [
        { name: "accountId", label: "account ID" },
        { name: "apiKey", label: "API key" },
      ],
    },
    async connectWithKey({ values, webhookUrl }) {
      if (values.apiKey !== "right-key") throw new BookingSystemError("The booking system refused this key.");
      const secret = randomUUID();
      state.webhooks.push({ url: webhookUrl, secret });
      return {
        hotel: { externalHotelId: values.accountId, name: `Account ${values.accountId}`, bookingPageUrl: null },
        credentials: JSON.stringify({ apiKey: values.apiKey, secret, token: "first" }),
      };
    },
    async disconnect(session) {
      const { secret } = JSON.parse(session.credentials);
      state.webhooks = state.webhooks.filter((webhook) => webhook.secret !== secret);
    },
    async readEvent(request, session) {
      if (!session) return null;
      const credentials = JSON.parse(session.credentials);
      if (request.headers.get("x-secret") !== credentials.secret) return null;
      const { bookingId } = await request.json();
      // Like Guesty, it renews its token now and then.
      await session.save(JSON.stringify({ ...credentials, token: "renewed" }));
      const booking = state.bookings.get(bookingId);
      return booking ? { type: "booking", eventId: randomUUID(), booking } : { type: "other" };
    },
    async bookingsChangedSince() {
      // Like Lodgify, its list of bookings doesn't say which code they used.
      return [...state.bookings.values()].map(({ code, ...booking }) => booking);
    },
  };

  // What the booking system does when a guest books or the hotel changes a booking.
  async function send(hotelId: string, booking: BookingUpdate, secret?: string) {
    state.bookings.set(booking.bookingId, booking);
    const webhook = state.webhooks.find((w) => w.url === webhookUrl(hotelId));
    const request = new Request(webhookUrl(hotelId), {
      method: "POST",
      headers: { "x-secret": secret ?? webhook?.secret ?? "" },
      body: JSON.stringify({ bookingId: booking.bookingId }),
    });
    return takeInHotelMessage(db, system, connector, hotelId, request);
  }

  return { connector, state, send };
}

const booking = (fields: Partial<BookingUpdate> = {}): BookingUpdate => ({
  bookingId: "b-1",
  reference: "R-1",
  version: 1,
  status: "confirmed",
  code: "MIA10",
  checkIn: "2026-12-01",
  checkOut: "2026-12-04",
  currency: "EUR",
  amountCents: 42000,
  extrasCents: 3000,
  ...fields,
});

let db: Db;
let pretend: ReturnType<typeof pretendKeySystem>;
let hotelId: string;

async function newHotel(name: string) {
  return createHotel(db, {
    name,
    bookingSystem: system,
    bookingPageUrl: "https://hotel.example/book",
    discountPercent: 10,
    commissionBps: 1000,
  });
}

function connect(hotel = hotelId, values = { accountId: "acc-1", apiKey: "right-key" }) {
  return connectWithKey(db, system, pretend.connector, { hotelId: hotel, values, webhookUrl: webhookUrl(hotel) });
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  pretend = pretendKeySystem();
  hotelId = (await newHotel("Seaside Cottages")).id;
  const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId, creatorId: mia.id, slug: "mia-seaside", code: "MIA10" });
});

describe("connecting with a pasted key", () => {
  it("asks for every field, and says when the booking system refuses the key", async () => {
    await expect(connect(hotelId, { accountId: "acc-1", apiKey: " " })).rejects.toThrow(new InputError("Paste the API key."));
    await expect(connect(hotelId, { accountId: "acc-1", apiKey: "wrong" })).rejects.toBeInstanceOf(BookingSystemError);
    expect(await getConnection(db, hotelId)).toBeNull();
  });

  it("connects, gives the booking system the hotel's own address, and stores the key encrypted", async () => {
    await connect(hotelId, { accountId: " acc-1 ", apiKey: "right-key" });

    expect(await getConnection(db, hotelId)).toMatchObject({ externalHotelName: "Account acc-1", disconnectedAt: null });
    expect(pretend.state.webhooks.map((w) => w.url)).toEqual([webhookUrl(hotelId)]);
    const [row] = await db.select({ credentials: connections.credentials }).from(connections);
    expect(row.credentials).not.toContain("right-key");
    expect(JSON.parse(decrypt(row.credentials ?? ""))).toMatchObject({ apiKey: "right-key" });
  });

  it("won't connect one account to two hotels, and takes back what it set up", async () => {
    await connect();
    const other = await newHotel("Hilltop");

    await expect(connect(other.id)).rejects.toThrow("Account acc-1 is already connected to another hotel");
    expect(pretend.state.webhooks.map((w) => w.url)).toEqual([webhookUrl(hotelId)]);
    expect(await getConnection(db, other.id)).toBeNull();
  });

  it("leaves the codes to the hotel", async () => {
    await connect();

    expect(await sendCodes(db, pretend.connector, hotelId)).toEqual([]);
    expect(await listLinksForHotel(db, hotelId)).toMatchObject([{ code: "MIA10", codeSent: false }]);
  });
});

describe("messages to the hotel's own address", () => {
  it("takes in a booking with a creator's code, and its cancellation", async () => {
    await connect();

    expect(await pretend.send(hotelId, booking())).toBe("taken");
    expect(await listBookingsForHotel(db, hotelId)).toMatchObject([
      { reference: "R-1", creatorName: "Mia", status: "confirmed", source: system },
    ]);
    expect(await pretend.send(hotelId, booking({ version: 2, status: "cancelled" }))).toBe("taken");
    expect(await listBookingsForHotel(db, hotelId)).toMatchObject([{ status: "cancelled" }]);
  });

  it("keeps credentials the connector renewed", async () => {
    await connect();
    await pretend.send(hotelId, booking());

    const [row] = await db.select({ credentials: connections.credentials }).from(connections);
    expect(JSON.parse(decrypt(row.credentials ?? ""))).toMatchObject({ token: "renewed" });
  });

  it("refuses a message the hotel's credentials don't vouch for", async () => {
    await connect();

    expect(await pretend.send(hotelId, booking(), "someone-else")).toBe("refused");
    expect(await listBookingsForHotel(db, hotelId)).toEqual([]);
  });

  it("answers for hotels that aren't connected", async () => {
    expect(await pretend.send(hotelId, booking())).toBe("not connected");
    expect(await pretend.send("not-a-hotel", booking())).toBe("not connected");
    await connect();
    await disconnectHotel(db, pretend.connector, hotelId);

    expect(pretend.state.webhooks).toEqual([]);
    expect(await pretend.send(hotelId, booking())).toBe("not connected");
  });
});

it("catches up on bookings whose code it isn't told, without losing the creator", async () => {
  await connect();
  await pretend.send(hotelId, booking());
  pretend.state.bookings.set("b-1", booking({ version: 2, checkOut: "2026-12-05" }));
  pretend.state.bookings.set("b-2", booking({ bookingId: "b-2", reference: "R-2" }));

  expect(await catchUp(db, pretend.connector, hotelId)).toBe(2);
  // The known booking changes and keeps its creator; the other one can't be
  // told apart from a booking without a code, so it's left out.
  expect(await listBookingsForHotel(db, hotelId)).toMatchObject([
    { reference: "R-1", checkOut: "2026-12-05", creatorName: "Mia" },
  ]);
});
