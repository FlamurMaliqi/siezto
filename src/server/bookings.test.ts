import { beforeEach, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { addBooking, listBookingsForHotel, setBookingStatus } from "./bookings";
import { createCreator } from "./creators";
import { InputError, isUniqueViolation } from "./errors";
import { createHotel, listHotels } from "./hotels";
import { addCreatorToHotel, listCodesForHotel, listLinksForHotel } from "./links";

let db: Db;
let hotelId: string;
let codeId: string;

const booking = {
  reference: "VAY-1001",
  checkIn: "2026-12-01",
  checkOut: "2026-12-04",
  amountCents: 42000,
  currency: "EUR",
  status: "confirmed" as const,
};

async function newHotel(name: string) {
  return createHotel(db, {
    name,
    bookingSystem: "vayada",
    bookingPageUrl: "https://alpina.booking.vayada.com",
    discountPercent: 10,
    commissionBps: 1000,
  });
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  const hotel = await newHotel("Hotel Alpina");
  const creator = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId: hotel.id, creatorId: creator.id, slug: "mia-alpina", code: "MIA10" });
  hotelId = hotel.id;
  [{ id: codeId }] = await listCodesForHotel(db, hotel.id);
});

it("lists a booking under the creator whose code it used", async () => {
  await addBooking(db, { ...booking, hotelId, codeId });

  expect(await listBookingsForHotel(db, hotelId)).toMatchObject([
    { reference: "VAY-1001", code: "MIA10", creatorName: "Mia", amountCents: 42000, status: "confirmed" },
  ]);
  expect(await listLinksForHotel(db, hotelId)).toMatchObject([{ bookingCount: 1 }]);
  expect(await listHotels(db)).toMatchObject([{ bookingCount: 1 }]);
});

it("updates a booking's status", async () => {
  const added = await addBooking(db, { ...booking, hotelId, codeId });
  await setBookingStatus(db, { hotelId, bookingId: added.id, status: "cancelled" });

  expect(await listBookingsForHotel(db, hotelId)).toMatchObject([{ status: "cancelled" }]);
});

it("rejects a code from another hotel", async () => {
  const other = await newHotel("Seehof");
  await expect(addBooking(db, { ...booking, hotelId: other.id, codeId })).rejects.toBeInstanceOf(InputError);
});

it("records each booking once", async () => {
  await addBooking(db, { ...booking, hotelId, codeId });
  await expect(addBooking(db, { ...booking, hotelId, codeId })).rejects.toSatisfy(isUniqueViolation);
});

it("refuses a check-out before the check-in", async () => {
  await expect(addBooking(db, { ...booking, hotelId, codeId, checkOut: "2026-11-30" })).rejects.toThrow();
});
