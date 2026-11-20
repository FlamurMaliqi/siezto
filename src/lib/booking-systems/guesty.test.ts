import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { connections } from "@/db/schema";
import { fakeGuestyKey, pretendGuesty, signedMessage } from "@/dev/fake-guesty";
import { listBookingsForHotel } from "@/server/bookings";
import { catchUp, connectWithKey, disconnectHotel, getConnection, takeInHotelMessage } from "@/server/connections";
import { createCreator } from "@/server/creators";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel, followLink, listLinksForHotel } from "@/server/links";
import { decrypt } from "@/server/secrets";
import { guesty } from "./guesty";

// Guesty from end to end: the hotel pastes its client ID and secret, makes
// the creator's coupon in Guesty by hand, and the bookings come in by
// themselves. The pretend Guesty is in src/dev/fake-guesty.ts.

const stay = { checkIn: "2026-12-01", checkOut: "2026-12-04" };
const day = 24 * 60 * 60 * 1000;

let db: Db;
let pretend: ReturnType<typeof pretendGuesty>;
let hotelId: string;

const webhookUrl = (hotel: string) => `https://creator-links.test/webhooks/guesty/${hotel}`;

// What pasting the key on the hotel's page does.
function connect(values: Record<string, string> = fakeGuestyKey, url = webhookUrl(hotelId)) {
  return connectWithKey(db, "guesty", pretend.connector, { hotelId, values, webhookUrl: url });
}

function bookings() {
  return listBookingsForHotel(db, hotelId);
}

async function storedCredentials() {
  const [row] = await db.select({ credentials: connections.credentials }).from(connections);
  return { stored: row.credentials ?? "", credentials: JSON.parse(decrypt(row.credentials ?? "")) };
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  pretend = pretendGuesty((hotel, request) => takeInHotelMessage(db, "guesty", pretend.connector, hotel, request));
  const hotel = await createHotel(db, {
    name: "Seaside Cottages",
    bookingSystem: "guesty",
    bookingPageUrl: "https://seaside.guestybookings.com/en/properties",
    discountPercent: 10,
    commissionBps: 1000,
  });
  hotelId = hotel.id;
  const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId, creatorId: mia.id, slug: "mia-seaside", code: "MIA10" });
  // The owner makes the creator's coupon in Guesty by hand.
  pretend.fake.addCoupon("MIA10", 10);
});

describe("the creator's link", () => {
  it("opens Guesty's booking site, where the guest types the code in", async () => {
    expect((await followLink(db, "mia-seaside"))?.bookingLink).toBe("https://seaside.guestybookings.com/en/properties");
  });

  it("fills in the code where the hotel's own website has a place for it", () => {
    expect(guesty.bookingLink("https://seaside.example/book?coupon={code}", "MIA10")).toBe(
      "https://seaside.example/book?coupon=MIA10",
    );
  });
});

describe("connecting", () => {
  it("connects with the pasted client ID and secret, and subscribes the hotel's own address", async () => {
    await connect();

    expect(await getConnection(db, hotelId)).toMatchObject({ externalHotelName: "Seaside Cottages", disconnectedAt: null });
    expect(pretend.fake.state.webhooks).toMatchObject([
      { url: webhookUrl(hotelId), events: ["reservation.created.v2", "reservation.updated.v2"] },
    ]);
    const { stored, credentials } = await storedCredentials();
    expect(stored).not.toContain(fakeGuestyKey.clientSecret);
    expect(credentials).toMatchObject({ ...fakeGuestyKey, webhookSecret: pretend.fake.state.webhooks[0].secret });
    // One login, kept for the next calls.
    expect(pretend.fake.state.tokenRequests).toHaveLength(1);
    // The owner makes the codes in Guesty; Creator Links can't.
    expect(await listLinksForHotel(db, hotelId)).toMatchObject([{ code: "MIA10", codeSent: false }]);
  });

  it("says when Guesty refuses the key", async () => {
    await expect(connect({ ...fakeGuestyKey, clientSecret: "wrong" })).rejects.toThrow(
      "Guesty refused this client ID and secret.",
    );
    expect(pretend.fake.state.webhooks).toEqual([]);
    expect(await getConnection(db, hotelId)).toBeNull();
  });

  it("says when the day's 5 logins are used up", async () => {
    for (let i = 0; i < 5; i++) await connect({ ...fakeGuestyKey, clientSecret: "wrong" }).catch(() => {});

    await expect(connect()).rejects.toThrow("only 5 logins a day");
  });

  it("needs a public https address, and checks that before using a login", async () => {
    await expect(connect(fakeGuestyKey, `http://localhost:3000/webhooks/guesty/${hotelId}`)).rejects.toThrow(
      "Guesty only sends updates to an https address.",
    );
    expect(pretend.fake.state.tokenRequests).toEqual([]);
  });

  it("reuses the subscription when the hotel connects again", async () => {
    await connect();
    await pretend.connector.connectWithKey({ values: fakeGuestyKey, webhookUrl: webhookUrl(hotelId) });

    expect(pretend.fake.state.webhooks).toHaveLength(1);
  });
});

describe("bookings", () => {
  beforeEach(() => connect());

  it("takes in a booking with a creator's code by itself, and its cancellation", async () => {
    const reservation = await pretend.fake.book({ ...stay, coupon: "mia10" });

    // 3 nights at 150 with 10% off the room, plus a cleaning fee of 60.
    expect(await bookings()).toMatchObject([
      {
        reference: reservation.confirmationCode,
        creatorName: "Mia",
        status: "confirmed",
        source: "guesty",
        checkIn: stay.checkIn,
        checkOut: stay.checkOut,
        currency: "EUR",
        amountCents: 46500,
        extrasCents: 6000,
      },
    ]);

    pretend.clock.now += 60_000;
    await pretend.fake.cancel(reservation.reservationId);
    expect(await bookings()).toMatchObject([{ reference: reservation.confirmationCode, status: "cancelled" }]);
    expect(pretend.fake.state.sent.map((sent) => sent.status)).toEqual([200, 200]);
  });

  it("leaves out bookings without a creator's code", async () => {
    await pretend.fake.book(stay);

    expect(await bookings()).toEqual([]);
    expect(pretend.fake.state.sent).toMatchObject([{ status: 200 }]);
  });

  it("refuses messages Guesty didn't sign for this hotel, and old ones", async () => {
    const reservation = await pretend.fake.book({ ...stay, coupon: "MIA10" });
    const body = JSON.stringify({ event: "reservation.updated.v2", data: { reservationId: reservation.reservationId } });
    const { secret } = pretend.fake.state.webhooks[0];

    const forged = signedMessage(webhookUrl(hotelId), "whsec_c29tZW9uZSBlbHNl", body, pretend.clock.now);
    expect((await pretend.deliver(forged)).status).toBe(401);
    const old = signedMessage(webhookUrl(hotelId), secret, body, pretend.clock.now - 10 * 60_000);
    expect((await pretend.deliver(old)).status).toBe(401);
  });

  it("fails while Guesty's report lacks the booking, so Guesty sends it again", async () => {
    pretend.fake.state.reportBehind = true;
    const reservation = await pretend.fake.book({ ...stay, coupon: "MIA10" });
    expect(pretend.fake.state.sent).toMatchObject([{ status: 500 }]);
    expect(await bookings()).toEqual([]);

    pretend.fake.state.reportBehind = false;
    expect(await catchUp(db, pretend.connector, hotelId)).toBe(1);
    expect(await bookings()).toMatchObject([{ reference: reservation.confirmationCode, creatorName: "Mia" }]);
  });

  it("keeps its login for a day, then renews it and stores the new one", async () => {
    await pretend.fake.book({ ...stay, coupon: "MIA10" });
    expect(pretend.fake.state.tokenRequests).toHaveLength(1);
    const before = (await storedCredentials()).credentials.accessToken;

    pretend.clock.now += day;
    await pretend.fake.book({ checkIn: "2027-01-10", checkOut: "2027-01-12", coupon: "MIA10" });

    expect(pretend.fake.state.tokenRequests).toHaveLength(2);
    expect((await storedCredentials()).credentials.accessToken).not.toBe(before);
    expect(await bookings()).toHaveLength(2);
  });
});

describe("catching up", () => {
  beforeEach(() => connect());

  it("fetches bookings and cancellations whose messages got lost", async () => {
    const kept = await pretend.fake.book({ ...stay, coupon: "MIA10" });
    pretend.fake.state.losingUpdates = true;
    pretend.clock.now += 60_000;
    const lost = await pretend.fake.book({ checkIn: "2027-02-01", checkOut: "2027-02-03", coupon: "MIA10" });
    await pretend.fake.cancel(kept.reservationId);

    expect(await catchUp(db, pretend.connector, hotelId)).toBe(2);
    expect(await bookings()).toMatchObject([
      { reference: lost.confirmationCode, status: "confirmed" },
      { reference: kept.confirmationCode, status: "cancelled" },
    ]);
  });

  it("doesn't undo a newer change with an older message", async () => {
    pretend.fake.state.losingUpdates = true;
    const reservation = await pretend.fake.book({ ...stay, coupon: "MIA10" });
    pretend.clock.now += 60_000;
    await pretend.fake.cancel(reservation.reservationId);
    await catchUp(db, pretend.connector, hotelId);

    // A late message for the booking reads it as it is now, so it stays cancelled.
    const body = JSON.stringify({
      event: "reservation.created.v2",
      data: { reservationId: reservation.reservationId },
      meta: { eventId: "late-1" },
    });
    const late = signedMessage(webhookUrl(hotelId), pretend.fake.state.webhooks[0].secret, body, pretend.clock.now);
    expect((await pretend.deliver(late)).status).toBe(200);
    expect(await bookings()).toMatchObject([{ status: "cancelled" }]);
  });
});

describe("disconnecting", () => {
  beforeEach(() => connect());

  it("removes the subscription, and messages after that are turned away", async () => {
    await disconnectHotel(db, pretend.connector, hotelId);

    expect(pretend.fake.state.webhooks).toEqual([]);
    expect((await getConnection(db, hotelId))?.disconnectedAt).not.toBeNull();
    await pretend.fake.book({ ...stay, coupon: "MIA10" });
    expect(await bookings()).toEqual([]);
  });

  it("works after the owner deleted the key in Guesty", async () => {
    pretend.fake.state.keyDeleted = true;
    pretend.clock.now += day;

    await disconnectHotel(db, pretend.connector, hotelId);
    expect((await getConnection(db, hotelId))?.disconnectedAt).not.toBeNull();
  });
});
