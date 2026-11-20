import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { connections } from "@/db/schema";
import { fakeLodgifyKey } from "@/dev/fake-lodgify";
import { pretendLodgify } from "@/dev/pretend-lodgify";
import { listBookingsForHotel } from "@/server/bookings";
import { catchUp, connectWithKey, disconnectHotel, getConnection, takeInHotelMessage } from "@/server/connections";
import { createCreator } from "@/server/creators";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel, followLink, listLinksForHotel } from "@/server/links";
import { decrypt } from "@/server/secrets";
import { lodgify } from "./lodgify";

const stay = { arrival: "2026-12-01", departure: "2026-12-04" };

let db: Db;
let pretend: ReturnType<typeof pretendLodgify>;
let hotelId: string;

const webhookUrl = (hotel: string) => `https://creator-links.test/webhooks/lodgify/${hotel}`;

// What pasting the key on the hotel's page does.
function connect(apiKey = fakeLodgifyKey) {
  return connectWithKey(db, "lodgify", pretend.connector, { hotelId, values: { apiKey }, webhookUrl: webhookUrl(hotelId) });
}

function bookings() {
  return listBookingsForHotel(db, hotelId);
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  pretend = pretendLodgify((hotel, request) => takeInHotelMessage(db, "lodgify", pretend.connector, hotel, request));
  const hotel = await createHotel(db, {
    name: "Seaside Cottage",
    bookingSystem: "lodgify",
    bookingPageUrl: "https://checkout.lodgify.com/seaside/501/reservation",
    discountPercent: 10,
    commissionBps: 1000,
  });
  hotelId = hotel.id;
  const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId, creatorId: mia.id, slug: "mia-seaside", code: "MIA10" });
  // The owner makes the creator's code in Lodgify by hand.
  pretend.fake.addPromotion("MIA10", 10);
});

describe("the creator's link", () => {
  it("fills in the code on a Lodgify checkout page", async () => {
    expect((await followLink(db, "mia-seaside"))?.bookingLink).toBe(
      "https://checkout.lodgify.com/seaside/501/reservation?promotion=MIA10",
    );
  });

  it("opens any other booking page as it is", () => {
    expect(lodgify.bookingLink("https://seaside.example/book", "MIA10")).toBe("https://seaside.example/book");
    expect(lodgify.bookingLink("https://checkout.lodgify.com/seaside/501/reservation", null)).toBe(
      "https://checkout.lodgify.com/seaside/501/reservation",
    );
  });
});

describe("connecting", () => {
  it("connects with the pasted key and subscribes the hotel's own addresses", async () => {
    await connect();

    expect(await getConnection(db, hotelId)).toMatchObject({ externalHotelName: "Seaside Cottage", disconnectedAt: null });
    expect(pretend.fake.state.webhooks.map((w) => w.url)).toContain(`${webhookUrl(hotelId)}?event=booking_change`);
    expect(pretend.fake.state.webhooks).toHaveLength(6);
    const [row] = await db.select({ credentials: connections.credentials }).from(connections);
    expect(row.credentials).not.toContain(fakeLodgifyKey);
    expect(JSON.parse(decrypt(row.credentials ?? ""))).toMatchObject({ apiKey: fakeLodgifyKey });
    // The owner makes the codes in Lodgify; Creator Links can't.
    expect(await listLinksForHotel(db, hotelId)).toMatchObject([{ code: "MIA10", codeSent: false }]);
  });

  it("says when Lodgify doesn't accept the key", async () => {
    await expect(connect("wrong-key")).rejects.toThrow("Lodgify didn't accept this API key.");
    expect(pretend.fake.state.webhooks).toEqual([]);
  });

  it("removes its webhooks on disconnect, and connects again", async () => {
    await connect();
    await disconnectHotel(db, pretend.connector, hotelId);
    expect(pretend.fake.state.webhooks).toEqual([]);

    await connect();
    expect(pretend.fake.state.webhooks).toHaveLength(6);
  });

  it("replaces webhooks an earlier connection left behind", async () => {
    await connect();
    // Disconnected here without reaching Lodgify, so its webhooks stayed.
    await db.update(connections).set({ disconnectedAt: new Date(), credentials: null });

    await connect();
    expect(pretend.fake.state.webhooks).toHaveLength(6);
  });

  it("still disconnects after the owner had the key replaced", async () => {
    await connect();
    pretend.fake.replaceKey();

    await disconnectHotel(db, pretend.connector, hotelId);
    expect((await getConnection(db, hotelId))?.disconnectedAt).toBeInstanceOf(Date);
  });
});

describe("bookings", () => {
  it("hears about a booking with a creator's code by itself, and its cancellation", async () => {
    await connect();
    const booking = await pretend.fake.book({ code: "MIA10", ...stay, breakfast: true });

    // Three nights at 120 with 10% off, 40 for cleaning, and 10 a night for breakfast.
    expect(await bookings()).toMatchObject([
      {
        reference: String(booking.id),
        code: "MIA10",
        creatorName: "Mia",
        status: "confirmed",
        source: "lodgify",
        checkIn: "2026-12-01",
        checkOut: "2026-12-04",
        amountCents: 39400,
        extrasCents: 7000,
      },
    ]);

    pretend.clock.now += 60_000;
    await pretend.fake.change(booking.id, "cancel");
    expect(await bookings()).toMatchObject([{ status: "cancelled", creatorName: "Mia" }]);
  });

  it("follows changes to the stay", async () => {
    await connect();
    const booking = await pretend.fake.book({ code: "MIA10", ...stay });
    pretend.clock.now += 60_000;
    await pretend.fake.change(booking.id, "add_night");

    expect(await bookings()).toMatchObject([{ checkOut: "2026-12-05", amountCents: 47200 }]);
  });

  it("skips bookings without a creator's code, and waits for Booked", async () => {
    await connect();
    await pretend.fake.book({ ...stay });
    const open = await pretend.fake.book({ code: "MIA10", ...stay, status: "Open" });
    expect(await bookings()).toEqual([]);

    pretend.clock.now += 60_000;
    await pretend.fake.change(open.id, "book");
    expect(await bookings()).toMatchObject([{ reference: String(open.id), status: "confirmed" }]);
  });

  it("reads the booking as it is now, whatever order the webhooks come in", async () => {
    await connect();
    pretend.updates.hold = true;
    const booking = await pretend.fake.book({ code: "MIA10", ...stay });
    pretend.clock.now += 60_000;
    await pretend.fake.change(booking.id, "cancel");
    const [created, ...later] = pretend.updates.held;

    for (const request of later) await pretend.deliver(request);
    pretend.clock.now += 60_000;
    await pretend.deliver(created);
    expect(await bookings()).toMatchObject([{ status: "cancelled" }]);
  });

  it("refuses a message Lodgify didn't sign", async () => {
    await connect();
    pretend.updates.hold = true;
    await pretend.fake.book({ code: "MIA10", ...stay });
    const body = await pretend.updates.held[0].text();
    const forged = (secret: string, sent = body) =>
      new Request(`${webhookUrl(hotelId)}?event=booking_new_any_status`, {
        method: "POST",
        headers: { "ms-signature": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` },
        body: sent,
      });

    expect(await takeInHotelMessage(db, "lodgify", pretend.connector, hotelId, forged("someone-else"))).toBe("refused");
    const secret = pretend.fake.state.webhooks[0].secret;
    const changed = body.replace('"MIA10"', '"SARA10"');
    expect(await takeInHotelMessage(db, "lodgify", pretend.connector, hotelId, forged(secret, changed))).toBe("refused");
    expect(await bookings()).toEqual([]);
    // Lowercase works too, though Lodgify writes the signature in capitals.
    expect(await takeInHotelMessage(db, "lodgify", pretend.connector, hotelId, forged(secret))).toBe("taken");
  });

  it("catches up on cancellations it missed, keeping the creator", async () => {
    await connect();
    const booking = await pretend.fake.book({ code: "MIA10", ...stay });
    pretend.fake.state.losingUpdates = true;
    pretend.clock.now += 60_000;
    await pretend.fake.change(booking.id, "cancel");
    // A creator booking whose webhook got lost can't be found: Lodgify's
    // list of bookings doesn't say which code they used.
    await pretend.fake.book({ code: "MIA10", ...stay });

    pretend.clock.now += 60_000;
    expect(await catchUp(db, pretend.connector, hotelId)).toBe(2);
    expect(await bookings()).toMatchObject([{ reference: String(booking.id), status: "cancelled", creatorName: "Mia" }]);
  });
});
