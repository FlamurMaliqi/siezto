import { eq } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import { type Db, getDb } from "@/db";
import { bookings, monthlyCheckBookings, monthlyChecks } from "@/db/schema";
import { today } from "@/lib/commission";
import { createCreator } from "@/server/creators";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel, listCodesForHotel } from "@/server/links";
import { POST } from "./route";

let db: Db;
let bookingId: string;
let openCheckId: string;
// This month's list is open until the 7th of next month, whatever day the tests run.
const openToken = "o".repeat(43);
const closedToken = "c".repeat(43);

function post(token: string, fields: Record<string, string>) {
  return POST(
    new Request(`http://localhost/check/${token}/mark`, { method: "POST", body: new URLSearchParams(fields) }),
    { params: Promise.resolve({ token }) },
  );
}

async function markOnOpenList() {
  const [row] = await db.select().from(monthlyCheckBookings).where(eq(monthlyCheckBookings.checkId, openCheckId));
  return row.mark;
}

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  db = await getDb();
  const hotel = await createHotel(db, {
    name: "Hotel Alpina",
    bookingSystem: "other",
    bookingPageUrl: "https://hotel-alpina.example.com/book",
    discountPercent: 10,
    commissionBps: 1000,
  });
  const creator = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId: hotel.id, creatorId: creator.id, slug: "mia-alpina", code: "MIA10" });
  const [code] = await listCodesForHotel(db, hotel.id);
  const [booking] = await db
    .insert(bookings)
    .values({
      hotelId: hotel.id,
      codeId: code.id,
      reference: "A",
      checkIn: "2020-01-01",
      checkOut: "2020-01-03",
      amountCents: 30000,
      currency: "EUR",
      status: "confirmed",
    })
    .returning();
  bookingId = booking.id;
  const [open, closed] = await db
    .insert(monthlyChecks)
    .values([
      { hotelId: hotel.id, month: today().slice(0, 7), token: openToken },
      { hotelId: hotel.id, month: "2020-01", token: closedToken },
    ])
    .returning();
  openCheckId = open.id;
  await db.insert(monthlyCheckBookings).values([
    { checkId: open.id, bookingId },
    { checkId: closed.id, bookingId },
  ]);
});

it("marks a booking, takes the mark off, and sends the hotel back to its list", async () => {
  const response = await post(openToken, { bookingId, mark: "cancelled" });
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe(`/check/${openToken}#booking-${bookingId}`);
  expect(await markOnOpenList()).toBe("cancelled");

  await post(openToken, { bookingId, mark: "" });
  expect(await markOnOpenList()).toBeNull();
});

it("sends the hotel back with the reason when a mark can't be taken", async () => {
  const closed = await post(closedToken, { bookingId, mark: "cancelled" });
  expect(closed.headers.get("location")).toBe(
    `/check/${closedToken}?error=${encodeURIComponent("This check closed on 7 February 2020.")}`,
  );
  const unknown = await post(openToken, { bookingId, mark: "checked_out" });
  expect(unknown.headers.get("location")).toContain("?error=");
  expect(await markOnOpenList()).toBeNull();
});
