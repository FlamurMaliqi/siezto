import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { type BookingStatus, bookings, creators, hotels } from "@/db/schema";
import { billMonth, getInvoice, getPayout, listInvoices, listPayouts, markInvoicePaid, markPayoutPaid } from "./billing";
import { setBookingStatus } from "./bookings";
import { createCreator, listCreators } from "./creators";
import { InputError } from "./errors";
import { createHotel } from "./hotels";
import { addCreatorToHotel, listCodesForHotel } from "./links";

let db: Db;
let hotelId: string;
const codeIds: Record<string, string> = {};

// A booking as a booking system reports it: what the guest paid, and the extras in it.
async function booking(input: {
  code: string;
  reference: string;
  checkOut: string;
  paid: number;
  extras?: number;
  status: BookingStatus;
  currency?: string;
}) {
  const [row] = await db
    .insert(bookings)
    .values({
      hotelId,
      codeId: codeIds[input.code],
      reference: input.reference,
      checkIn: "2026-09-25",
      checkOut: input.checkOut,
      amountCents: input.paid,
      extrasCents: input.extras ?? 0,
      currency: input.currency ?? "EUR",
      status: input.status,
      source: "vayada",
    })
    .returning();
  return row;
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  const hotel = await createHotel(db, {
    name: "Hotel Alpina",
    bookingSystem: "vayada",
    bookingPageUrl: "https://alpina.booking.vayada.com",
    discountPercent: 10,
    commissionBps: 1000,
    creatorBps: 800,
  });
  hotelId = hotel.id;
  const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null, payoutDetails: "IBAN CH93 0076 2011 6238 5295 7" });
  const sara = await createCreator(db, { name: "Sara", handle: "sara", email: null });
  await addCreatorToHotel(db, { hotelId, creatorId: mia.id, slug: "mia-alpina", code: "MIA10" });
  await addCreatorToHotel(db, { hotelId, creatorId: sara.id, slug: "sara-alpina", code: "SARA10" });
  for (const code of await listCodesForHotel(db, hotelId)) codeIds[code.code] = code.id;

  // Approved in October: 14 days after check-outs on 10 October or before.
  await booking({ code: "MIA10", reference: "A", checkOut: "2026-10-10", paid: 37800, status: "checked_out" });
  await booking({ code: "MIA10", reference: "B", checkOut: "2026-10-12", paid: 45000, extras: 3000, status: "checked_out" });
  await booking({ code: "SARA10", reference: "C", checkOut: "2026-10-05", paid: 25000, status: "confirmed" });
  // Called off, so nobody earns.
  await booking({ code: "SARA10", reference: "D", checkOut: "2026-10-01", paid: 30000, status: "cancelled" });
  await booking({ code: "SARA10", reference: "E", checkOut: "2026-10-02", paid: 30000, status: "no_show" });
  // Approved on 3 November.
  await booking({ code: "MIA10", reference: "F", checkOut: "2026-10-20", paid: 42000, status: "confirmed" });
});

describe("billing a month", () => {
  it("makes one invoice per hotel and one payout per creator", async () => {
    expect(await billMonth(db, "2026-10", "2026-11-01")).toEqual({ invoices: 1, payouts: 2 });

    // 10% of the room prices 378 + 420 (450 minus 30 for extras) + 250.
    const [invoice] = await listInvoices(db);
    expect(invoice).toMatchObject({ number: "CL-202610-1", hotelName: "Hotel Alpina", totalCents: 10480, paidAt: null });
    const lines = (await getInvoice(db, invoice.id))?.lines ?? [];
    expect(lines.map((line) => [line.reference, line.roomCents, line.commissionCents, line.approvedOn])).toEqual([
      ["C", 25000, 2500, "2026-10-19"],
      ["A", 37800, 3780, "2026-10-24"],
      ["B", 42000, 4200, "2026-10-26"],
    ]);

    // 8% of the room prices for each creator.
    expect((await listPayouts(db)).map((payout) => [payout.creatorName, payout.totalCents])).toEqual([
      ["Mia", 6384],
      ["Sara", 2000],
    ]);
  });

  it("won't bill a month that isn't over, or bill it twice", async () => {
    await expect(billMonth(db, "2026-11", "2026-11-30")).rejects.toThrow("November 2026 isn't over yet.");
    await billMonth(db, "2026-10", "2026-11-01");
    await expect(billMonth(db, "2026-10", "2026-11-02")).rejects.toBeInstanceOf(InputError);
    expect(await listInvoices(db)).toHaveLength(1);
  });

  it("bills a commission approved later in a later month", async () => {
    await billMonth(db, "2026-10", "2026-11-01");
    await billMonth(db, "2026-11", "2026-12-01");

    const november = (await listInvoices(db)).find((invoice) => invoice.month === "2026-11");
    expect(november).toMatchObject({ number: "CL-202611-1", totalCents: 4200 });
    expect((await getInvoice(db, november?.id ?? ""))?.lines.map((line) => line.reference)).toEqual(["F"]);
  });

  it("keeps a billed commission as it was", async () => {
    await billMonth(db, "2026-10", "2026-11-01");
    const [{ id: invoiceId }] = await listInvoices(db);
    const [a] = await db.select().from(bookings).where(eq(bookings.reference, "A"));
    await setBookingStatus(db, { hotelId, bookingId: a.id, status: "cancelled" });
    await db.update(hotels).set({ commissionBps: 1500 });

    expect(await getInvoice(db, invoiceId)).toMatchObject({ totalCents: 10480, lines: { length: 3 } });
    await billMonth(db, "2026-11", "2026-12-01");
    expect((await listInvoices(db)).map((invoice) => invoice.totalCents)).toEqual([6300, 10480]);
  });

  it("bills each currency on its own", async () => {
    await booking({ code: "MIA10", reference: "G", checkOut: "2026-10-03", paid: 30000, status: "checked_out", currency: "CHF" });
    await billMonth(db, "2026-10", "2026-11-01");

    expect((await listInvoices(db)).map((invoice) => [invoice.currency, invoice.totalCents])).toEqual([
      ["CHF", 3000],
      ["EUR", 10480],
    ]);
    expect((await listPayouts(db)).map((payout) => [payout.creatorName, payout.currency, payout.totalCents])).toEqual([
      ["Mia", "CHF", 2400],
      ["Mia", "EUR", 6384],
      ["Sara", "EUR", 2000],
    ]);
  });
});

it("marks invoices and payouts paid", async () => {
  await billMonth(db, "2026-10", "2026-11-01");
  const [invoice] = await listInvoices(db);
  const [payout] = await listPayouts(db);
  await markInvoicePaid(db, invoice.id);
  await markPayoutPaid(db, payout.id);

  expect((await listInvoices(db))[0].paidAt).toBeInstanceOf(Date);
  expect((await listPayouts(db))[0].paidAt).toBeInstanceOf(Date);
});

it("keeps payout details encrypted, and shows them only on the payout", async () => {
  await billMonth(db, "2026-10", "2026-11-01");
  const mia = (await listPayouts(db)).find((payout) => payout.creatorName === "Mia");

  expect((await getPayout(db, mia?.id ?? ""))?.payoutDetails).toBe("IBAN CH93 0076 2011 6238 5295 7");
  const [stored] = await db.select({ payoutDetails: creators.payoutDetails }).from(creators).where(eq(creators.handle, "mia"));
  expect(stored.payoutDetails).not.toContain("CH93");
  expect(await listCreators(db)).toMatchObject([{ hasPayoutDetails: true }, { hasPayoutDetails: false }]);
  expect((await listCreators(db))[0]).not.toHaveProperty("payoutDetails");
});

it("gives the creator the whole commission when no share is set", async () => {
  const hotel = await createHotel(db, {
    name: "Seehof",
    bookingSystem: "vayada",
    bookingPageUrl: "https://seehof.booking.vayada.com",
    discountPercent: 10,
    commissionBps: 900,
  });
  expect(hotel.creatorBps).toBe(900);
});
