import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { hotels } from "@/db/schema";
import type { BookingSystem } from "@/lib/booking-systems";
import { InputError, isUuid } from "./errors";

export type Hotel = typeof hotels.$inferSelect;

export type NewHotel = {
  name: string;
  bookingSystem: BookingSystem;
  bookingPageUrl: string;
  discountPercent: number;
  commissionBps: number;
  // Without it, the creator gets the whole commission.
  creatorBps?: number;
  // Without them, creators' links go straight to the booking page.
  perkPage?: boolean;
  perk?: string | null;
};

export async function createHotel(db: Db, hotel: NewHotel): Promise<Hotel> {
  const [row] = await db
    .insert(hotels)
    .values({ ...hotel, creatorBps: hotel.creatorBps ?? hotel.commissionBps })
    .returning();
  return row;
}

export async function getHotel(db: Db, id: string): Promise<Hotel | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(hotels).where(eq(hotels.id, id));
  return row ?? null;
}

// Where the hotel's monthly check goes. Null removes it, and then the hotel
// is billed without a check.
export async function setCheckEmail(db: Db, hotelId: string, email: string | null) {
  if (!isUuid(hotelId)) throw new InputError("That hotel doesn't exist.");
  await db.update(hotels).set({ checkEmail: email }).where(eq(hotels.id, hotelId));
}

// The hotel's own website, as the admin typed it. Null removes it.
export async function setWebsite(db: Db, hotelId: string, website: string | null) {
  const updated = isUuid(hotelId)
    ? await db.update(hotels).set({ website }).where(eq(hotels.id, hotelId)).returning({ id: hotels.id })
    : [];
  if (updated.length === 0) throw new InputError("That hotel doesn't exist.");
}

// Turns the perk page on or off, and sets what else guests get.
export async function setPerkPage(db: Db, hotelId: string, input: { perkPage: boolean; perk: string | null }) {
  const updated = isUuid(hotelId)
    ? await db.update(hotels).set(input).where(eq(hotels.id, hotelId)).returning({ id: hotels.id })
    : [];
  if (updated.length === 0) throw new InputError("That hotel doesn't exist.");
}

// The counts name their tables in plain SQL: in a one-table query Drizzle
// leaves column names unqualified, and the subquery would then compare its
// own columns.
export async function listHotels(db: Db) {
  return db
    .select({
      ...getTableColumns(hotels),
      creatorCount: sql<number>`(select count(*) from links l where l.hotel_id = hotels.id)`.mapWith(Number),
      bookingCount: sql<number>`(select count(*) from bookings b where b.hotel_id = hotels.id)`.mapWith(Number),
    })
    .from(hotels)
    .orderBy(asc(hotels.name));
}
