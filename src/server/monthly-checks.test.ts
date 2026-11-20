import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { type BookingStatus, bookings, connections } from "@/db/schema";
import { billMonth, getInvoice, listInvoices } from "./billing";
import { addBooking, listBookingsForHotel, setBookingStatus } from "./bookings";
import { takeInEvent } from "./connections";
import { createCreator } from "./creators";
import { listOutbox, type Mailer, outboxMailer } from "./email";
import { InputError } from "./errors";
import { createHotel, setCheckEmail } from "./hotels";
import { addCreatorToHotel, listCodesForHotel } from "./links";
import { getCheck, listChecks, markBooking, runDueToday } from "./monthly-checks";

let db: Db;
const hotelIds: Record<string, string> = {};
const codeIds: Record<string, string> = {};
const baseUrl = "https://go.example.com";

async function addHotel(name: string, checkEmail: string | null) {
  const hotel = await createHotel(db, {
    name,
    bookingSystem: "other",
    bookingPageUrl: `https://${name.toLowerCase().replace(/ /g, "-")}.example.com/book`,
    discountPercent: 10,
    commissionBps: 1000,
    creatorBps: 800,
  });
  await setCheckEmail(db, hotel.id, checkEmail);
  hotelIds[name] = hotel.id;
  return hotel.id;
}

async function booking(input: { hotel: string; code: string; reference: string; checkOut: string; paid: number; status: BookingStatus }) {
  await db.insert(bookings).values({
    hotelId: hotelIds[input.hotel],
    codeId: codeIds[input.code],
    reference: input.reference,
    checkIn: "2026-09-25",
    checkOut: input.checkOut,
    amountCents: input.paid,
    currency: "EUR",
    status: input.status,
  });
}

const run = (onDay: string, mailer: Mailer = outboxMailer(db)) => runDueToday(db, mailer, baseUrl, onDay);

// The hotel's link, from the email it got.
async function linkTokenFor(to: string) {
  const email = (await listOutbox(db)).find((sent) => sent.to === to);
  return /\/check\/([A-Za-z0-9_-]{43})/.exec(email?.text ?? "")?.[1] ?? "";
}

async function bookingId(reference: string) {
  const [row] = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.reference, reference));
  return row.id;
}

async function billedReferences(hotel: string, month: string) {
  const invoice = (await listInvoices(db)).find((one) => one.hotelName === hotel && one.month === month);
  return (await getInvoice(db, invoice?.id ?? ""))?.lines.map((line) => line.reference) ?? [];
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  const alpina = await addHotel("Hotel Alpina", "front@alpina.example.com");
  const seehof = await addHotel("Seehof", "desk@seehof.example.com");
  // A hotel with nothing to check.
  await addHotel("Lindenhof", "info@lindenhof.example.com");
  const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  const sara = await createCreator(db, { name: "Sara", handle: "sara", email: null });
  await addCreatorToHotel(db, { hotelId: alpina, creatorId: mia.id, slug: "mia-alpina", code: "MIA10" });
  await addCreatorToHotel(db, { hotelId: alpina, creatorId: sara.id, slug: "sara-alpina", code: "SARA10" });
  await addCreatorToHotel(db, { hotelId: seehof, creatorId: mia.id, slug: "mia-seehof", code: "MIASEE" });
  for (const id of [alpina, seehof]) {
    for (const code of await listCodesForHotel(db, id)) codeIds[code.code] = code.id;
  }

  // On October's bill: approved by its end, 14 days after check-outs on 17 October or before.
  await booking({ hotel: "Hotel Alpina", code: "MIA10", reference: "A", checkOut: "2026-10-10", paid: 37800, status: "checked_out" });
  await booking({ hotel: "Hotel Alpina", code: "MIA10", reference: "B", checkOut: "2026-10-12", paid: 42000, status: "confirmed" });
  await booking({ hotel: "Hotel Alpina", code: "SARA10", reference: "C", checkOut: "2026-10-05", paid: 25000, status: "confirmed" });
  await booking({ hotel: "Seehof", code: "MIASEE", reference: "S", checkOut: "2026-10-08", paid: 30000, status: "checked_out" });
  // Not on it: called off by the booking system, or approved only in November.
  await booking({ hotel: "Hotel Alpina", code: "SARA10", reference: "D", checkOut: "2026-10-01", paid: 30000, status: "cancelled" });
  await booking({ hotel: "Hotel Alpina", code: "MIA10", reference: "F", checkOut: "2026-10-20", paid: 42000, status: "confirmed" });
});

describe("on the 1st", () => {
  it("emails each hotel a link to the bookings the bill on the 8th would take in", async () => {
    expect(await run("2026-11-01")).toEqual({ month: "2026-10", sent: 2, problems: [], billed: false });

    const outbox = await listOutbox(db);
    expect(outbox.map((email) => email.to).sort()).toEqual(["desk@seehof.example.com", "front@alpina.example.com"]);
    const alpinaEmail = outbox.find((email) => email.to === "front@alpina.example.com");
    expect(alpinaEmail?.subject).toBe("Your creator bookings for October 2026: anything to mark by 7 November 2026?");
    expect(alpinaEmail?.text).toContain(`${baseUrl}/check/`);
    expect(alpinaEmail?.text).toContain("has 3 bookings made with a creator's code");

    const check = await getCheck(db, await linkTokenFor("front@alpina.example.com"), "2026-11-01");
    expect(check).toMatchObject({ hotelName: "Hotel Alpina", month: "2026-10", deadline: "2026-11-07", open: true });
    expect(check?.bookings.map((listed) => [listed.reference, listed.checkOut, listed.roomCents, listed.code, listed.mark])).toEqual([
      ["A", "2026-10-10", 37800, "MIA10", null],
      ["B", "2026-10-12", 42000, "MIA10", null],
      ["C", "2026-10-05", 25000, "SARA10", null],
    ]);
  });

  it("sends no email to a hotel with nothing to check, or without a check email", async () => {
    await addHotel("Bergblick", null);
    await run("2026-11-01");

    expect((await listOutbox(db)).map((email) => email.to)).not.toContain("info@lindenhof.example.com");
    expect((await listChecks(db)).map((check) => [check.hotelName, check.bookingCount, check.sentTo])).toEqual([
      ["Hotel Alpina", 3, "front@alpina.example.com"],
      ["Lindenhof", 0, null],
      ["Seehof", 1, "desk@seehof.example.com"],
    ]);
  });

  it("sends a list again when sending it failed", async () => {
    const failing: Mailer = {
      async send() {
        throw new Error("The email service is down.");
      },
    };
    expect(await run("2026-11-01", failing)).toMatchObject({
      sent: 0,
      problems: ["Hotel Alpina: The email service is down.", "Seehof: The email service is down."],
    });
    expect(await run("2026-11-02")).toMatchObject({ sent: 2, problems: [] });
  });

  it("sends nothing for a month that was billed already", async () => {
    await billMonth(db, "2026-10", "2026-11-01");
    expect(await run("2026-11-02")).toMatchObject({ sent: 0 });
    expect(await listOutbox(db)).toHaveLength(0);
  });
});

describe("the hotel's link", () => {
  it("lets the hotel mark a cancelled booking, which the bill on the 8th leaves out", async () => {
    await run("2026-11-01");
    const token = await linkTokenFor("front@alpina.example.com");
    await markBooking(db, { token, bookingId: await bookingId("A"), mark: "cancelled" }, "2026-11-07");

    expect((await getCheck(db, token, "2026-11-07"))?.bookings.map((listed) => listed.mark)).toEqual(["cancelled", null, null]);
    expect(await run("2026-11-08")).toMatchObject({ billed: true });
    expect(await billedReferences("Hotel Alpina", "2026-10")).toEqual(["C", "B"]);
    expect(await billedReferences("Seehof", "2026-10")).toEqual(["S"]);

    // A check-out typed in by hand doesn't win over the mark. The booking's
    // status stays as it was, and the mark keeps it off later bills too.
    const a = (await listBookingsForHotel(db, hotelIds["Hotel Alpina"])).find((listed) => listed.reference === "A");
    expect(a).toMatchObject({ status: "checked_out", hotelMark: "cancelled", invoiceId: null });
    await run("2026-12-01");
    await run("2026-12-08");
    expect(await billedReferences("Hotel Alpina", "2026-11")).toEqual(["F"]);
  });

  it("keeps the hotel's mark on an email copy's booking whose check-out was typed in by hand", async () => {
    // Email copies only ever say confirmed or cancelled, so a check-out on
    // one was set by hand. It isn't a report from the booking system.
    const alpina = hotelIds["Hotel Alpina"];
    const copied = await addBooking(db, {
      hotelId: alpina,
      codeId: codeIds.SARA10,
      reference: "E",
      checkIn: "2026-10-02",
      checkOut: "2026-10-06",
      amountCents: 30000,
      currency: "EUR",
      status: "confirmed",
      source: "email",
    });
    await run("2026-11-01");
    const token = await linkTokenFor("front@alpina.example.com");
    await markBooking(db, { token, bookingId: copied.id, mark: "cancelled" }, "2026-11-02");
    await setBookingStatus(db, { hotelId: alpina, bookingId: copied.id, status: "checked_out" });

    expect((await getCheck(db, token, "2026-11-03"))?.bookings.find((listed) => listed.reference === "E")).toMatchObject({
      checkOutReportedBy: null,
      mark: "cancelled",
    });
    // The hotel can still change its mark, and the bill leaves the booking out.
    await markBooking(db, { token, bookingId: copied.id, mark: "no_show" }, "2026-11-03");
    await run("2026-11-08");
    expect(await billedReferences("Hotel Alpina", "2026-10")).toEqual(["C", "A", "B"]);
  });

  it("lets the hotel take a mark off until the deadline", async () => {
    await run("2026-11-01");
    const token = await linkTokenFor("front@alpina.example.com");
    await markBooking(db, { token, bookingId: await bookingId("A"), mark: "no_show" }, "2026-11-03");
    await markBooking(db, { token, bookingId: await bookingId("A"), mark: null }, "2026-11-04");

    await run("2026-11-08");
    expect(await billedReferences("Hotel Alpina", "2026-10")).toEqual(["C", "A", "B"]);
  });

  it("doesn't work for another hotel's bookings, or another month's", async () => {
    await run("2026-11-01");
    const seehofToken = await linkTokenFor("desk@seehof.example.com");
    const alpinaToken = await linkTokenFor("front@alpina.example.com");

    expect((await getCheck(db, seehofToken, "2026-11-02"))?.bookings.map((listed) => listed.reference)).toEqual(["S"]);
    await expect(
      markBooking(db, { token: seehofToken, bookingId: await bookingId("A"), mark: "cancelled" }, "2026-11-02"),
    ).rejects.toThrow("That booking isn't on this list.");
    // F goes on November's bill, so it isn't on October's list.
    await expect(
      markBooking(db, { token: alpinaToken, bookingId: await bookingId("F"), mark: "cancelled" }, "2026-11-02"),
    ).rejects.toThrow("That booking isn't on this list.");

    const wrongToken = "x".repeat(43);
    expect(await getCheck(db, wrongToken, "2026-11-02")).toBeNull();
    await expect(
      markBooking(db, { token: wrongToken, bookingId: await bookingId("A"), mark: "cancelled" }, "2026-11-02"),
    ).rejects.toThrow("This link doesn't work.");
  });

  it("stops working after the 7th", async () => {
    await run("2026-11-01");
    const token = await linkTokenFor("front@alpina.example.com");

    await expect(
      markBooking(db, { token, bookingId: await bookingId("A"), mark: "cancelled" }, "2026-11-08"),
    ).rejects.toThrow("This check closed on 7 November 2026.");
    expect(await getCheck(db, token, "2026-11-08")).toMatchObject({ open: false, bookings: [] });
  });
});

describe("on the 8th", () => {
  it("bills once, however often the command runs", async () => {
    await run("2026-11-01");
    await run("2026-11-01");
    await run("2026-11-05");
    expect(await listOutbox(db)).toHaveLength(2);

    expect(await run("2026-11-08")).toMatchObject({ billed: true });
    expect(await run("2026-11-08")).toMatchObject({ billed: false });
    expect(await run("2026-11-09")).toMatchObject({ billed: false });
    expect((await listInvoices(db)).map((invoice) => invoice.hotelName)).toEqual(["Hotel Alpina", "Seehof"]);
    expect(await listOutbox(db)).toHaveLength(2);
  });

  it("won't bill by hand while hotels can still mark bookings", async () => {
    await run("2026-11-01");
    await expect(billMonth(db, "2026-10", "2026-11-07")).rejects.toThrow(
      "Hotels can mark October 2026's bookings until 7 November 2026. Bill it after that.",
    );
    await expect(billMonth(db, "2026-10", "2026-11-07")).rejects.toBeInstanceOf(InputError);
  });

  it("keeps a booking that came in after the list for next month's list", async () => {
    await run("2026-11-01");
    await booking({ hotel: "Hotel Alpina", code: "SARA10", reference: "G", checkOut: "2026-10-09", paid: 20000, status: "confirmed" });
    await run("2026-11-08");
    expect(await billedReferences("Hotel Alpina", "2026-10")).toEqual(["C", "A", "B"]);

    await run("2026-12-01");
    const november = (await listChecks(db)).find((check) => check.hotelName === "Hotel Alpina" && check.month === "2026-11");
    expect(november).toMatchObject({ bookingCount: 2 });
    await run("2026-12-08");
    expect(await billedReferences("Hotel Alpina", "2026-11")).toEqual(["G", "F"]);
  });

  it("bills a hotel without a check email as before", async () => {
    await setCheckEmail(db, hotelIds["Hotel Alpina"], null);
    expect(await run("2026-11-01")).toMatchObject({ sent: 1 });
    await booking({ hotel: "Hotel Alpina", code: "SARA10", reference: "G", checkOut: "2026-10-09", paid: 20000, status: "confirmed" });

    await run("2026-11-08");
    expect(await billedReferences("Hotel Alpina", "2026-10")).toEqual(["C", "G", "A", "B"]);
  });
});

describe("when the booking system reports the check-out", () => {
  // Bergsee is connected to Vayada, which reports its bookings itself.
  async function report(status: BookingStatus, version: number) {
    await takeInEvent(db, "vayada", {
      type: "booking",
      eventId: `bergsee-${version}`,
      externalHotelId: "bergsee-1",
      booking: {
        bookingId: "vayada-booking-1",
        reference: "V",
        version,
        status,
        code: "LENA10",
        checkIn: "2026-10-01",
        checkOut: "2026-10-04",
        currency: "EUR",
        amountCents: 50000,
        extrasCents: 0,
      },
    });
  }

  const bergseeCheck = async () => (await listChecks(db)).find((check) => check.hotelName === "Bergsee");

  beforeEach(async () => {
    const bergsee = await createHotel(db, {
      name: "Bergsee",
      bookingSystem: "vayada",
      bookingPageUrl: "https://bergsee.booking.vayada.com",
      discountPercent: 10,
      commissionBps: 1000,
      creatorBps: 800,
    });
    await setCheckEmail(db, bergsee.id, "desk@bergsee.example.com");
    await db
      .insert(connections)
      .values({ hotelId: bergsee.id, bookingSystem: "vayada", externalHotelId: "bergsee-1", externalHotelName: "Bergsee" });
    const lena = await createCreator(db, { name: "Lena", handle: "lena", email: null });
    await addCreatorToHotel(db, { hotelId: bergsee.id, creatorId: lena.id, slug: "lena-bergsee", code: "LENA10" });
    await report("confirmed", 1);
  });

  it("counts the stay when the check-out comes after the hotel's mark", async () => {
    await run("2026-11-01");
    const token = await linkTokenFor("desk@bergsee.example.com");
    await markBooking(db, { token, bookingId: await bookingId("V"), mark: "cancelled" }, "2026-11-02");
    expect(await bergseeCheck()).toMatchObject({ bookingCount: 1, markedCount: 1 });

    await report("checked_out", 2);
    expect((await getCheck(db, token, "2026-11-03"))?.bookings).toMatchObject([
      { reference: "V", checkOutReportedBy: "Vayada" },
    ]);
    expect(await bergseeCheck()).toMatchObject({ markedCount: 0 });
    await run("2026-11-08");
    expect(await billedReferences("Bergsee", "2026-10")).toEqual(["V"]);
  });

  it("shows a check-out reported first on the list, and takes no mark for it", async () => {
    await report("checked_out", 2);
    await run("2026-11-01");
    const token = await linkTokenFor("desk@bergsee.example.com");

    expect((await getCheck(db, token, "2026-11-02"))?.bookings).toMatchObject([
      { reference: "V", checkOutReportedBy: "Vayada", mark: null },
    ]);
    await expect(
      markBooking(db, { token, bookingId: await bookingId("V"), mark: "no_show" }, "2026-11-02"),
    ).rejects.toThrow("Vayada reported that the guest checked out, so this booking counts as a stay.");
    await run("2026-11-08");
    expect(await billedReferences("Bergsee", "2026-10")).toEqual(["V"]);
  });

  it("keeps the hotel's mark when the booking system reports anything else", async () => {
    await run("2026-11-01");
    const token = await linkTokenFor("desk@bergsee.example.com");
    await markBooking(db, { token, bookingId: await bookingId("V"), mark: "no_show" }, "2026-11-02");
    await report("confirmed", 2);

    expect((await getCheck(db, token, "2026-11-03"))?.bookings).toMatchObject([
      { reference: "V", checkOutReportedBy: null, mark: "no_show" },
    ]);
    await run("2026-11-08");
    expect(await billedReferences("Bergsee", "2026-10")).toEqual([]);
  });
});
