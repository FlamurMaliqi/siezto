import { sql } from "drizzle-orm";
import { check, date, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import type { BookingSystem } from "@/lib/booking-systems";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const hotels = pgTable(
  "hotels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    bookingSystem: text("booking_system").$type<BookingSystem>().notNull(),
    // Where guests book, as an origin like https://alpina.booking.vayada.com.
    bookingPageUrl: text("booking_page_url").notNull(),
    // What guests get off with a creator's code, in percent.
    discountPercent: integer("discount_percent").notNull(),
    // What the hotel pays on a stay, in basis points: 1000 is 10%.
    commissionBps: integer("commission_bps").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("hotels_discount_percent_range", sql`${t.discountPercent} between 1 and 90`),
    check("hotels_commission_bps_range", sql`${t.commissionBps} between 1 and 10000`),
  ],
);

export const creators = pgTable("creators", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  // Lowercase, used in links and codes: mia, sara-travels.
  handle: text("handle").notNull().unique(),
  email: text("email"),
  createdAt: createdAt(),
});

// One per creator and hotel. The slug is the creator's link (<site>/<slug>),
// and it stays the same when the code behind it is replaced.
export const links = pgTable(
  "links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id),
    slug: text("slug").notNull().unique(),
    // Only a count: nothing about the guest is stored.
    clicks: integer("clicks").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("links_hotel_creator_unique").on(t.hotelId, t.creatorId)],
);

// The discount code behind a link. A leaked code is retired and replaced;
// bookings keep pointing at the code they used.
export const codes = pgTable(
  "codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    linkId: uuid("link_id")
      .notNull()
      .references(() => links.id),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id),
    code: text("code").notNull(),
    createdAt: createdAt(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("codes_hotel_code_unique").on(t.hotelId, t.code),
    uniqueIndex("codes_one_active_per_link").on(t.linkId).where(sql`${t.retiredAt} is null`),
  ],
);

export const bookingStatuses = ["confirmed", "cancelled", "no_show", "checked_out"] as const;
export type BookingStatus = (typeof bookingStatuses)[number];

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id),
    codeId: uuid("code_id")
      .notNull()
      .references(() => codes.id),
    // The booking system's own reference for the booking.
    reference: text("reference").notNull(),
    checkIn: date("check_in", { mode: "string" }).notNull(),
    checkOut: date("check_out", { mode: "string" }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull(),
    status: text("status").$type<BookingStatus>().notNull(),
    // How the booking reached us: "manual" until the Vayada connection exists.
    source: text("source").notNull().default("manual"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bookings_hotel_reference_unique").on(t.hotelId, t.reference),
    check("bookings_dates_in_order", sql`${t.checkOut} > ${t.checkIn}`),
    check("bookings_amount_not_negative", sql`${t.amountCents} >= 0`),
    check(
      "bookings_status_known",
      sql`${t.status} in ('confirmed', 'cancelled', 'no_show', 'checked_out')`,
    ),
  ],
);
