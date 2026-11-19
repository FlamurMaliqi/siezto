import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { connectRequests, connections, receivedEvents } from "@/db/schema";
import { pretendVayada } from "@/dev/pretend-vayada";
import { addBooking, listBookingsForHotel } from "./bookings";
import {
  catchUp,
  completeConnection,
  disconnectHotel,
  getConnection,
  sendCodes,
  startConnecting,
  takeConnectRequest,
  takeInEvent,
} from "./connections";
import { createCreator } from "./creators";
import { InputError } from "./errors";
import { createHotel } from "./hotels";
import { addCreatorToHotel, followLink, listCodesForHotel, listLinksForHotel, replaceCode } from "./links";
import { decrypt } from "./secrets";

const returnUrl = "https://creator-links.test/admin/connect/vayada";
const stay = { checkIn: "2026-12-01", checkOut: "2026-12-04" };

let db: Db;
let vayada: ReturnType<typeof pretendVayada>;
let hotelId: string;
let miaLinkId: string;

async function newHotel(name: string) {
  return createHotel(db, {
    name,
    bookingSystem: "vayada",
    bookingPageUrl: "https://old-address.example",
    discountPercent: 10,
    commissionBps: 1000,
  });
}

// What clicking Connect and then Allow in Vayada does.
async function connect(hotel = hotelId) {
  const url = await startConnecting(db, vayada.connector, { hotelId: hotel, returnUrl });
  const back = new URL(vayada.fake.approve(url));
  const request = await takeConnectRequest(db, back.searchParams.get("state") ?? "");
  if (!request) throw new Error("The approval was lost.");
  await completeConnection(db, "vayada", vayada.connector, { request, code: back.searchParams.get("code") ?? "", returnUrl });
  return sendCodes(db, vayada.connector, hotel);
}

async function bookings() {
  return listBookingsForHotel(db, hotelId);
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  vayada = pretendVayada((event) => takeInEvent(db, "vayada", event));
  hotelId = (await newHotel("Hotel Alpina")).id;
  const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  miaLinkId = (await addCreatorToHotel(db, { hotelId, creatorId: mia.id, slug: "mia-alpina", code: "MIA10" })).id;
});

describe("connecting", () => {
  it("connects a hotel in one click and makes its codes in Vayada", async () => {
    expect(await connect()).toEqual([]);

    expect(await getConnection(db, hotelId)).toMatchObject({ externalHotelName: "Hotel Alpina", disconnectedAt: null });
    expect(vayada.fake.state.codes).toMatchObject([
      { code: "MIA10", discountType: "percentage", discountValue: "10", maxUses: 2147483647, status: "active" },
    ]);
    expect(await listLinksForHotel(db, hotelId)).toMatchObject([{ code: "MIA10", codeSent: true }]);
    // Vayada's hotel details replace the booking page address typed in by hand.
    expect((await followLink(db, "mia-alpina"))?.bookingLink).toBe("https://alpina.vayada.test/book?promoCode=MIA10");
  });

  it("stores the credentials encrypted", async () => {
    await connect();
    const [row] = await db.select({ credentials: connections.credentials }).from(connections);

    expect(row.credentials).not.toContain("accessToken");
    expect(JSON.parse(decrypt(row.credentials ?? ""))).toHaveProperty("refreshToken");
  });

  it("uses each approval once, and only for a while", async () => {
    const url = await startConnecting(db, vayada.connector, { hotelId, returnUrl });
    const state = new URL(url).searchParams.get("state") ?? "";
    await db.update(connectRequests).set({ createdAt: sql`now() - interval '1 hour'` });

    expect(await takeConnectRequest(db, state)).toBeNull();
    const fresh = new URL(await startConnecting(db, vayada.connector, { hotelId, returnUrl })).searchParams.get("state");
    expect(await takeConnectRequest(db, fresh ?? "")).not.toBeNull();
    expect(await takeConnectRequest(db, fresh ?? "")).toBeNull();
  });

  it("won't connect one Vayada hotel to two hotels here", async () => {
    await connect();
    const other = await newHotel("Seehof");

    await expect(connect(other.id)).rejects.toBeInstanceOf(InputError);
    expect(await getConnection(db, other.id)).toBeNull();
    expect(await getConnection(db, hotelId)).toMatchObject({ disconnectedAt: null });
  });

  it("says which code Vayada already has, and sends the others", async () => {
    vayada.fake.addCodeByHand("SARA10", 10);
    const sara = await createCreator(db, { name: "Sara", handle: "sara", email: null });
    await addCreatorToHotel(db, { hotelId, creatorId: sara.id, slug: "sara-alpina", code: "SARA10" });

    const problems = await connect();
    expect(problems).toEqual([expect.stringContaining("Vayada already has an active code SARA10")]);
    expect(await listLinksForHotel(db, hotelId)).toMatchObject([
      { code: "MIA10", codeSent: true },
      { code: "SARA10", codeSent: false },
    ]);
  });
});

describe("codes", () => {
  it("retires a replaced code in Vayada and makes the new one", async () => {
    await connect();
    await replaceCode(db, { hotelId, linkId: miaLinkId, code: "MIA10B" });

    expect(await sendCodes(db, vayada.connector, hotelId)).toEqual([]);
    expect(vayada.fake.state.codes.map((c) => [c.code, c.status])).toEqual([
      ["MIA10", "retired"],
      ["MIA10B", "active"],
    ]);
  });

  it("renews Vayada's access when it runs out", async () => {
    await connect();
    const before = await db.select({ credentials: connections.credentials }).from(connections);
    vayada.clock.now += 2 * 60 * 60 * 1000;

    await replaceCode(db, { hotelId, linkId: miaLinkId, code: "MIA10B" });
    expect(await sendCodes(db, vayada.connector, hotelId)).toEqual([]);
    const after = await db.select({ credentials: connections.credentials }).from(connections);
    expect(after[0].credentials).not.toBe(before[0].credentials);
  });
});

describe("booking updates", () => {
  it("hears about a booking with a creator's code by itself, and its changes", async () => {
    await connect();
    const booking = await vayada.fake.book({ code: "MIA10", ...stay, breakfast: true });

    // Three nights at 140 with 10% off, plus 15 a night for breakfast.
    expect(await bookings()).toMatchObject([
      {
        reference: booking.reference,
        code: "MIA10",
        creatorName: "Mia",
        status: "confirmed",
        source: "vayada",
        amountCents: 42300,
        extrasCents: 4500,
      },
    ]);

    await vayada.fake.change(booking.bookingId, "add_night");
    expect(await bookings()).toMatchObject([{ checkOut: "2026-12-05", amountCents: 56400 }]);
    await vayada.fake.change(booking.bookingId, "check_out");
    expect(await bookings()).toMatchObject([{ status: "checked_out" }]);
  });

  it("lets every guest use a creator's code", async () => {
    await connect();
    const first = await vayada.fake.book({ code: "MIA10", ...stay });
    const second = await vayada.fake.book({ code: "MIA10", ...stay });
    await vayada.fake.change(first.bookingId, "cancel");
    await vayada.fake.change(second.bookingId, "no_show");

    expect((await bookings()).map((b) => b.status).sort()).toEqual(["cancelled", "no_show"]);
  });

  it("counts an update once, and an older one changes nothing", async () => {
    await connect();
    const booking = await vayada.fake.book({ code: "MIA10", ...stay });
    vayada.updates.hold = true;
    await vayada.fake.change(booking.bookingId, "add_night");
    await vayada.fake.change(booking.bookingId, "cancel");
    const [changed, cancelled] = vayada.updates.held;

    await vayada.deliver(cancelled);
    await vayada.deliver(cancelled);
    await vayada.deliver(changed);
    expect(await bookings()).toMatchObject([{ status: "cancelled", checkOut: "2026-12-05" }]);
    const [{ count }] = await db.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(receivedEvents);
    expect(count).toBe(3);
  });

  it("gives nobody the commission when the code is taken off", async () => {
    await connect();
    const booking = await vayada.fake.book({ code: "MIA10", ...stay });
    await vayada.fake.change(booking.bookingId, "remove_code");

    expect(await bookings()).toMatchObject([{ code: null, creatorName: null }]);
    expect(await listLinksForHotel(db, hotelId)).toMatchObject([{ bookingCount: 0 }]);
  });

  it("takes over a booking first entered by hand", async () => {
    await connect();
    vayada.updates.hold = true;
    const booking = await vayada.fake.book({ code: "MIA10", ...stay });
    const [code] = await listCodesForHotel(db, hotelId);
    await addBooking(db, {
      hotelId,
      codeId: code.id,
      reference: booking.reference,
      ...stay,
      amountCents: 37800,
      currency: "EUR",
      status: "confirmed",
    });

    await vayada.deliver(vayada.updates.held[0]);
    expect(await bookings()).toMatchObject([{ reference: booking.reference, source: "vayada" }]);
  });

  it("catches up on updates that got lost", async () => {
    await connect();
    vayada.fake.state.losingUpdates = true;
    const kept = await vayada.fake.book({ code: "MIA10", ...stay });
    await vayada.fake.book({ code: "MIA10", ...stay });
    await vayada.fake.book({ code: "MIA10", ...stay });
    await vayada.fake.change(kept.bookingId, "check_out");
    expect(await bookings()).toEqual([]);

    // The pretend Vayada answers 2 bookings a page, so this also reads several pages.
    expect(await catchUp(db, vayada.connector, hotelId)).toBe(3);
    const caughtUp = await bookings();
    expect(caughtUp).toHaveLength(3);
    expect(caughtUp.find((b) => b.reference === kept.reference)).toMatchObject({ status: "checked_out" });
  });
});

describe("disconnecting", () => {
  it("stops the codes in Vayada when the hotel disconnects here", async () => {
    await connect();
    await disconnectHotel(db, vayada.connector, hotelId);

    expect(vayada.fake.state.connected).toBe(false);
    expect(vayada.fake.state.codes.map((c) => c.status)).toEqual(["retired"]);
    expect((await getConnection(db, hotelId))?.disconnectedAt).toBeInstanceOf(Date);
    expect(await listLinksForHotel(db, hotelId)).toMatchObject([{ codeSent: false }]);
    await expect(vayada.fake.book({ code: "MIA10", ...stay })).rejects.toThrow("isn't a working code");
  });

  it("hears when the hotel disconnects in Vayada, and connects again", async () => {
    await connect();
    await vayada.fake.disconnect();

    expect((await getConnection(db, hotelId))?.disconnectedAt).toBeInstanceOf(Date);
    const [row] = await db.select().from(connections).where(eq(connections.hotelId, hotelId));
    expect(row.credentials).toBeNull();

    expect(await connect()).toEqual([]);
    expect(await getConnection(db, hotelId)).toMatchObject({ disconnectedAt: null });
    expect(vayada.fake.state.codes.map((c) => [c.code, c.status])).toEqual([
      ["MIA10", "retired"],
      ["MIA10", "active"],
    ]);
  });
});
