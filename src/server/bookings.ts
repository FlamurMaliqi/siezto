import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db";
import {
  type BookingStatus,
  bookings,
  type CheckMark,
  codes,
  commissions,
  creators,
  invoices,
  links,
  monthlyCheckBookings,
} from "@/db/schema";
import { InputError, isUuid } from "./errors";

export type NewBooking = {
  hotelId: string;
  codeId: string;
  reference: string;
  checkIn: string;
  checkOut: string;
  amountCents: number;
  currency: string;
  status: BookingStatus;
  // The part of the amount for extras, which earns no commission.
  extrasCents?: number;
  // Typed in by hand, or read from a booking email the hotel copied to us.
  source?: "manual" | "email";
};

// Records a booking entered by hand or read from a copied booking email.
// Bookings a connected booking system reports come in through connections.ts.
export async function addBooking(db: Db, booking: NewBooking) {
  await checkCode(db, booking.hotelId, booking.codeId);
  const [row] = await db
    .insert(bookings)
    .values({ ...booking, source: booking.source ?? "manual" })
    .returning();
  return row;
}

export async function findBookingByReference(db: Db, hotelId: string, reference: string) {
  const [row] = await db
    .select({ id: bookings.id, status: bookings.status })
    .from(bookings)
    .where(and(eq(bookings.hotelId, hotelId), eq(bookings.reference, reference)));
  return row ?? null;
}

// Changes a booking's stay and amounts, for example after a copied email
// said the guest changed it. The code changes only when one is given.
export async function changeBooking(
  db: Db,
  input: Pick<NewBooking, "hotelId" | "checkIn" | "checkOut" | "amountCents" | "extrasCents" | "currency"> & {
    bookingId: string;
    codeId?: string;
  },
) {
  const { hotelId, bookingId, codeId, ...stay } = input;
  if (codeId) await checkCode(db, hotelId, codeId);
  await db
    .update(bookings)
    .set({ ...stay, ...(codeId ? { codeId } : {}), updatedAt: sql`now()` })
    .where(and(eq(bookings.id, bookingId), eq(bookings.hotelId, hotelId)));
}

async function checkCode(db: Db, hotelId: string, codeId: string) {
  const [code] = isUuid(codeId) ? await db.select({ hotelId: codes.hotelId }).from(codes).where(eq(codes.id, codeId)) : [];
  if (code?.hotelId !== hotelId) throw new InputError("That code doesn't belong to this hotel.");
}

export async function setBookingStatus(
  db: Db,
  input: { hotelId: string; bookingId: string; status: BookingStatus },
) {
  if (!isUuid(input.bookingId)) throw new InputError("That booking doesn't exist.");
  await db
    .update(bookings)
    .set({ status: input.status, updatedAt: sql`now()` })
    .where(and(eq(bookings.id, input.bookingId), eq(bookings.hotelId, input.hotelId)));
}

export async function listBookingsForHotel(db: Db, hotelId: string) {
  return db
    .select({
      id: bookings.id,
      reference: bookings.reference,
      checkIn: bookings.checkIn,
      checkOut: bookings.checkOut,
      amountCents: bookings.amountCents,
      extrasCents: bookings.extrasCents,
      currency: bookings.currency,
      status: bookings.status,
      source: bookings.source,
      code: codes.code,
      creatorName: creators.name,
      // Once billed: the commission as it was billed, and its invoice.
      billedCents: commissions.commissionCents,
      invoiceId: invoices.id,
      invoiceNumber: invoices.number,
      // What the hotel marked in its monthly check: then nobody earns from it.
      hotelMark: sql<CheckMark | null>`(select ${monthlyCheckBookings.mark} from ${monthlyCheckBookings}
        where ${monthlyCheckBookings.bookingId} = ${bookings.id} and ${monthlyCheckBookings.mark} is not null limit 1)`,
    })
    .from(bookings)
    // A booking whose code was taken off has no creator.
    .leftJoin(codes, eq(codes.id, bookings.codeId))
    .leftJoin(links, eq(links.id, codes.linkId))
    .leftJoin(creators, eq(creators.id, links.creatorId))
    .leftJoin(commissions, eq(commissions.bookingId, bookings.id))
    .leftJoin(invoices, eq(invoices.id, commissions.invoiceId))
    .where(eq(bookings.hotelId, hotelId))
    .orderBy(desc(bookings.checkIn));
}
