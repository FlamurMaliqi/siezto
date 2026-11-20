import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { connections } from "@/db/schema";
import { createFakeHostaway, fakeHostawayAccount } from "@/dev/fake-hostaway";
import { BookingSystemError } from "@/lib/booking-systems";
import { createHostawayConnector } from "@/lib/booking-systems/hostaway";
import { listBookingsForHotel } from "./bookings";
import { catchUp, connectWithKey, disconnectHotel, getConnection, takeInHotelMessage } from "./connections";
import { createCreator } from "./creators";
import { createHotel } from "./hotels";
import { addCreatorToHotel } from "./links";
import { decrypt } from "./secrets";

// A hotel on Hostaway, end to end against the pretend Hostaway: it pastes its
// key, makes the creator's code there by hand, and guests book and cancel.

const webhookUrl = (hotelId: string) => `https://creator-links.test/webhooks/hostaway/${hotelId}`;
const stay = { arrivalDate: "2026-12-01", departureDate: "2026-12-04" };

let db: Db;
let hotelId: string;
let clock: { now: number };
let fake: ReturnType<typeof createFakeHostaway>;
let connector: ReturnType<typeof createHostawayConnector>;

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  clock = { now: Date.parse("2026-11-20T10:00:00Z") };
  fake = createFakeHostaway({
    now: () => clock.now,
    pageSize: 2,
    // What Hostaway's webhook does: a POST to the hotel's own address.
    deliver: async (request) => {
      const hotel = new URL(request.url).pathname.split("/").at(-1) ?? "";
      const result = await takeInHotelMessage(db, "hostaway", connector, hotel, request);
      return new Response(result, { status: result === "taken" ? 200 : 401 });
    },
  });
  connector = createHostawayConnector({
    apiUrl: "https://api.hostaway.test",
    fetch: (url, init) => fake.handle(new Request(url, init)),
    now: () => clock.now,
    wait: async (ms) => {
      clock.now += ms;
    },
  });

  hotelId = (
    await createHotel(db, {
      name: "Seaside Cottages",
      bookingSystem: "hostaway",
      bookingPageUrl: "https://seaside.holidayfuture.com",
      discountPercent: 10,
      commissionBps: 1000,
    })
  ).id;
  const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId, creatorId: mia.id, slug: "mia-seaside", code: "MIA10" });
  // The owner makes Mia's code in Hostaway by hand.
  fake.addCoupon("MIA10", 10);
});

function connect(values = fakeHostawayAccount) {
  return connectWithKey(db, "hostaway", connector, { hotelId, values, webhookUrl: webhookUrl(hotelId) });
}

describe("connecting Hostaway with a pasted key", () => {
  it("says when Hostaway refuses the key", async () => {
    await expect(connect({ ...fakeHostawayAccount, apiKey: "wrong" })).rejects.toThrow(
      new BookingSystemError(
        "Hostaway refused this account ID and API key. Check both, or make a new key in Hostaway: Settings > Hostaway API.",
      ),
    );
    expect(await getConnection(db, hotelId)).toBeNull();
    expect(fake.state.webhooks).toEqual([]);
  });

  it("sets up a webhook to the hotel's own address, with a login only Creator Links knows", async () => {
    await connect();

    expect(await getConnection(db, hotelId)).toMatchObject({ externalHotelName: "Hostaway account 48213" });
    expect(fake.state.webhooks).toMatchObject([{ url: webhookUrl(hotelId) }]);
    const [row] = await db.select({ credentials: connections.credentials }).from(connections);
    expect(row.credentials).not.toContain(fakeHostawayAccount.apiKey);
    const stored = JSON.parse(decrypt(row.credentials ?? ""));
    expect(stored).toMatchObject({ login: fake.state.webhooks[0].login, password: fake.state.webhooks[0].password });
  });
});

describe("bookings", () => {
  it("takes in a booking with a creator's code by itself, and its cancellation", async () => {
    await connect();

    const reservation = await fake.book({ ...stay, coupon: "MIA10" });
    // 3 nights at 140, less 10%, is 378 for the room; cleaning is 60.
    expect(await listBookingsForHotel(db, hotelId)).toMatchObject([
      {
        reference: String(reservation.id),
        creatorName: "Mia",
        status: "confirmed",
        checkIn: "2026-12-01",
        checkOut: "2026-12-04",
        amountCents: 43800,
        extrasCents: 6000,
        source: "hostaway",
      },
    ]);

    clock.now += 60_000;
    await fake.cancel(reservation.id);
    expect(await listBookingsForHotel(db, hotelId)).toMatchObject([{ status: "cancelled", creatorName: "Mia" }]);
    expect(fake.state.failedWebhooks).toBe(0);
  });

  it("leaves out bookings without a creator's code", async () => {
    await connect();
    await fake.book(stay);

    expect(await listBookingsForHotel(db, hotelId)).toEqual([]);
  });

  it("refuses a webhook without the login Creator Links set up", async () => {
    await connect();
    fake.state.webhooks[0].password = "guessed";
    await fake.book({ ...stay, coupon: "MIA10" });

    expect(fake.state.failedWebhooks).toBe(1);
    expect(await listBookingsForHotel(db, hotelId)).toEqual([]);
  });

  it("makes a new token from the key when Hostaway stops the old one, and keeps it", async () => {
    await connect();
    const [before] = await db.select({ credentials: connections.credentials }).from(connections);
    fake.expireTokens();

    await fake.book({ ...stay, coupon: "MIA10" });
    expect(await listBookingsForHotel(db, hotelId)).toMatchObject([{ creatorName: "Mia" }]);
    const [after] = await db.select({ credentials: connections.credentials }).from(connections);
    expect(JSON.parse(decrypt(after.credentials ?? "")).token).not.toBe(JSON.parse(decrypt(before.credentials ?? "")).token);
  });

  it("catches up on bookings and cancellations whose webhooks got lost", async () => {
    await connect();
    const first = await fake.book({ ...stay, coupon: "MIA10" });
    fake.state.losingWebhooks = true;
    clock.now += 60_000;
    await fake.cancel(first.id);
    await fake.book({ arrivalDate: "2027-01-10", departureDate: "2027-01-12", coupon: "MIA10" });
    await fake.book({ arrivalDate: "2027-01-10", departureDate: "2027-01-12" });
    await fake.book({ arrivalDate: "2027-02-01", departureDate: "2027-02-03", coupon: "MIA10" });

    // Pages of 2: three bookings with Mia's code, one without.
    expect(await catchUp(db, connector, hotelId)).toBe(3);
    const bookings = await listBookingsForHotel(db, hotelId);
    expect(bookings.map((b) => [b.checkIn, b.status, b.creatorName]).sort()).toEqual([
      ["2026-12-01", "cancelled", "Mia"],
      ["2027-01-10", "confirmed", "Mia"],
      ["2027-02-01", "confirmed", "Mia"],
    ]);
  });
});

it("deletes its webhook and revokes its token on disconnect", async () => {
  await connect();
  const [row] = await db.select({ credentials: connections.credentials }).from(connections);
  const { token } = JSON.parse(decrypt(row.credentials ?? ""));

  await disconnectHotel(db, connector, hotelId);
  expect(fake.state.webhooks).toEqual([]);
  expect(fake.state.tokens.get(token)?.revoked).toBe(true);
  expect(await getConnection(db, hotelId)).toMatchObject({ disconnectedAt: expect.any(Date) });
});
