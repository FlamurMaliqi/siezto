import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { BookingSystem } from "@/lib/booking-systems";
import type { EmailReading } from "@/lib/email-copies/reader";
import type { FactTopic } from "@/lib/hotel-facts/fact-sheet";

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
    // What the hotel pays on a stay's room price, in basis points: 1000 is 10%.
    commissionBps: integer("commission_bps").notNull(),
    // The creator's part of it, also of the room price. Creator Links keeps
    // the rest: 800 of a 1000 commission leaves 2% for Creator Links.
    creatorBps: integer("creator_bps").notNull(),
    // Where the hotel's monthly check goes. Without it, the hotel is billed
    // without a check.
    checkEmail: text("check_email"),
    // Whether a creator's link first opens a small page with the offer and
    // the code (the perk page), instead of going straight to the booking page.
    perkPage: boolean("perk_page").notNull().default(false),
    // What else guests get, like "Free breakfast", shown on the perk page.
    perk: text("perk"),
    // The hotel's own website, as the hotel gave it in setup.
    website: text("website"),
    // Which booking system the hotel's website uses, by the finder's name
    // for it (src/lib/booking-system-finder/systems.ts), like "siteminder".
    // bookingSystem above says how Creator Links connects to it, which for
    // most of them is "other". Empty until the hotel says.
    bookingEngine: text("booking_engine"),
    createdAt: createdAt(),
  },
  (t) => [
    check("hotels_discount_percent_range", sql`${t.discountPercent} between 1 and 90`),
    check("hotels_commission_bps_range", sql`${t.commissionBps} between 1 and 10000`),
    check("hotels_creator_bps_range", sql`${t.creatorBps} between 0 and ${t.commissionBps}`),
  ],
);

export const creators = pgTable("creators", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  // Lowercase, used in links and codes: mia, sara-travels.
  handle: text("handle").notNull().unique(),
  email: text("email"),
  // Where the creator's money goes, like an IBAN or a PayPal address, encrypted.
  payoutDetails: text("payout_details"),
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
    // The booking system's id for the code, once Creator Links made it there.
    externalId: text("external_id"),
    // When the booking system's copy stopped working: after the code was
    // retired here, or when the hotel disconnected.
    externalRetiredAt: timestamp("external_retired_at", { withTimezone: true }),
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
    // Empty when the booking system reported that the code was taken off the
    // booking: then no creator earns from it.
    codeId: uuid("code_id").references(() => codes.id),
    // The booking system's own reference for the booking.
    reference: text("reference").notNull(),
    // For bookings the booking system reported itself: its id for the
    // booking, and the version of its latest update.
    externalId: text("external_id"),
    version: integer("version"),
    checkIn: date("check_in", { mode: "string" }).notNull(),
    checkOut: date("check_out", { mode: "string" }).notNull(),
    // What the guest pays, and the part of it for extras such as breakfast.
    // The commission is on the rest, the room price.
    amountCents: integer("amount_cents").notNull(),
    extrasCents: integer("extras_cents").notNull().default(0),
    currency: text("currency").notNull(),
    status: text("status").$type<BookingStatus>().notNull(),
    // How the booking reached us: "manual", or the booking system's name.
    source: text("source").notNull().default("manual"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bookings_hotel_reference_unique").on(t.hotelId, t.reference),
    uniqueIndex("bookings_hotel_external_unique").on(t.hotelId, t.externalId).where(sql`${t.externalId} is not null`),
    check("bookings_dates_in_order", sql`${t.checkOut} > ${t.checkIn}`),
    check("bookings_amount_not_negative", sql`${t.amountCents} >= 0`),
    check("bookings_extras_not_negative", sql`${t.extrasCents} >= 0`),
    check(
      "bookings_status_known",
      sql`${t.status} in ('confirmed', 'cancelled', 'no_show', 'checked_out')`,
    ),
  ],
);

// A hotel's connection to its booking system, one per hotel. It stays after
// the hotel disconnects, and connecting again reuses it.
export const connections = pgTable(
  "connections",
  {
    hotelId: uuid("hotel_id")
      .primaryKey()
      .references(() => hotels.id),
    bookingSystem: text("booking_system").$type<BookingSystem>().notNull(),
    // The booking system's id and name for the hotel.
    externalHotelId: text("external_hotel_id").notNull(),
    externalHotelName: text("external_hotel_name").notNull(),
    // What lets Creator Links act for the hotel, such as tokens, encrypted.
    // Empty once the hotel disconnected.
    credentials: text("credentials"),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
    // Booking updates from before this are in. Catching up fetches the ones
    // since, in case some got lost, also while the hotel was disconnected.
    caughtUpAt: timestamp("caught_up_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("connections_one_per_external_hotel")
      .on(t.bookingSystem, t.externalHotelId)
      .where(sql`${t.disconnectedAt} is null`),
  ],
);

// Approvals in progress: the hotel is on the booking system's approval page.
export const connectRequests = pgTable("connect_requests", {
  state: text("state").primaryKey(),
  hotelId: uuid("hotel_id")
    .notNull()
    .references(() => hotels.id),
  // Kept until the hotel comes back, to prove the approval is the one we asked for.
  verifier: text("verifier").notNull(),
  createdAt: createdAt(),
});

// Every message a booking system sent, so one that arrives twice counts once.
export const receivedEvents = pgTable(
  "received_events",
  {
    bookingSystem: text("booking_system").$type<BookingSystem>().notNull(),
    eventId: text("event_id").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.bookingSystem, t.eventId] })],
);

// Each month is billed once, after it's over.
export const billedMonths = pgTable("billed_months", {
  // Like "2026-10".
  month: text("month").primaryKey(),
  billedAt: timestamp("billed_at", { withTimezone: true }).notNull().defaultNow(),
});

// The hotel's monthly check. On the 1st, a hotel with a check email gets a
// link to its creator bookings on the bill for the month before. Until the
// end of the 7th, it marks the ones that were cancelled or where the guest
// didn't come, and the bill on the 8th leaves those out.
export const monthlyChecks = pgTable(
  "monthly_checks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id),
    // The month the bill is for, like "2026-11": its list goes out on 1 December.
    month: text("month").notNull(),
    // The secret in the hotel's link. It opens this list and no other.
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    // When the email with the link went out, and where to. Empty when the
    // list had nothing on it, or it wasn't sent yet.
    sentAt: timestamp("sent_at", { withTimezone: true }),
    sentTo: text("sent_to"),
  },
  (t) => [uniqueIndex("monthly_checks_hotel_month_unique").on(t.hotelId, t.month)],
);

export const checkMarks = ["cancelled", "no_show"] as const;
export type CheckMark = (typeof checkMarks)[number];

// The bookings on a hotel's list, and what the hotel marked. A booking
// without a mark counts as a stay. The mark is kept apart from the booking's
// status, which stays as the booking system reports it.
export const monthlyCheckBookings = pgTable(
  "monthly_check_bookings",
  {
    checkId: uuid("check_id")
      .notNull()
      .references(() => monthlyChecks.id),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    mark: text("mark").$type<CheckMark>(),
    markedAt: timestamp("marked_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.checkId, t.bookingId] }),
    check("monthly_check_bookings_mark_known", sql`${t.mark} in ('cancelled', 'no_show')`),
  ],
);

// Emails Creator Links sent. For now nothing really goes out: they wait
// here, and the admin's Outbox page shows them.
export const outboxEmails = pgTable("outbox_emails", {
  id: uuid("id").primaryKey().defaultRandom(),
  to: text("to_address").notNull(),
  subject: text("subject").notNull(),
  text: text("text").notNull(),
  createdAt: createdAt(),
});

// What a hotel owes Creator Links for a month, per currency.
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Like CL-202610-1.
    number: text("number").notNull().unique(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id),
    month: text("month")
      .notNull()
      .references(() => billedMonths.month),
    currency: text("currency").notNull(),
    totalCents: integer("total_cents").notNull(),
    createdAt: createdAt(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("invoices_hotel_month_currency_unique").on(t.hotelId, t.month, t.currency)],
);

// What Creator Links owes a creator for a month, per currency.
export const payouts = pgTable(
  "payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => creators.id),
    month: text("month")
      .notNull()
      .references(() => billedMonths.month),
    currency: text("currency").notNull(),
    totalCents: integer("total_cents").notNull(),
    createdAt: createdAt(),
    paidAt: timestamp("paid_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("payouts_creator_month_currency_unique").on(t.creatorId, t.month, t.currency)],
);

// A booking's commission, as it was billed: on one invoice and one payout.
// It stays as it was, even if the booking or the hotel's rates change later.
export const commissions = pgTable("commissions", {
  bookingId: uuid("booking_id")
    .primaryKey()
    .references(() => bookings.id),
  invoiceId: uuid("invoice_id")
    .notNull()
    .references(() => invoices.id),
  payoutId: uuid("payout_id")
    .notNull()
    .references(() => payouts.id),
  approvedOn: date("approved_on", { mode: "string" }).notNull(),
  // The room price, the rates, and what the hotel pays and the creator gets.
  roomCents: integer("room_cents").notNull(),
  commissionBps: integer("commission_bps").notNull(),
  creatorBps: integer("creator_bps").notNull(),
  commissionCents: integer("commission_cents").notNull(),
  creatorCents: integer("creator_cents").notNull(),
});

// Hotels that copy their booking emails to Creator Links, from booking
// systems Creator Links can't connect to. Each hotel has its own address:
// the mailbox's address with the hotel's token after a +.
export const emailCopies = pgTable("email_copies", {
  hotelId: uuid("hotel_id")
    .primaryKey()
    .references(() => hotels.id),
  // Random, so nobody can guess a hotel's address. It stays when copies are
  // turned off, so turning them on again keeps the address.
  token: text("token").notNull().unique(),
  turnedOnAt: timestamp("turned_on_at", { withTimezone: true }).notNull().defaultNow(),
  // Emails that arrive while copies are off are dropped.
  turnedOffAt: timestamp("turned_off_at", { withTimezone: true }),
});

// What came of a copied email:
// - unread: not read yet, or reading failed and is tried again;
// - booked: it recorded a new booking;
// - updated: it changed or cancelled a booking;
// - not_ours: a booking without a creator's code, so it's ignored;
// - not_a_booking: not about a booking at all;
// - check: the AI wasn't sure, so someone checks it by hand.
export const emailOutcomes = ["unread", "booked", "updated", "not_ours", "not_a_booking", "check"] as const;
export type EmailOutcome = (typeof emailOutcomes)[number];

// Each booking email a hotel copied to Creator Links, kept as received so
// the admin can check it. It holds the guest's details, so how long to keep
// it is still to be decided.
export const bookingEmails = pgTable(
  "booking_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id),
    // The email service's id for it, so an email that arrives twice counts once.
    messageId: text("message_id").notNull().unique(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    // As received. sentAt is the email's own Date line.
    fromAddress: text("from_address").notNull(),
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    sentAt: text("sent_at").notNull(),
    textBody: text("text_body").notNull(),
    htmlBody: text("html_body").notNull(),
    // What the AI read, as it answered.
    reading: jsonb("reading").$type<EmailReading>(),
    readAt: timestamp("read_at", { withTimezone: true }),
    outcome: text("outcome").$type<EmailOutcome>().notNull().default("unread"),
    // The outcome in a few words, for the admin.
    note: text("note"),
    // The booking it recorded or changed.
    bookingId: uuid("booking_id").references(() => bookings.id),
    // When someone checked it by hand, which takes it off the hotel's list.
    checkedAt: timestamp("checked_at", { withTimezone: true }),
  },
  (t) => [
    index("booking_emails_hotel_received").on(t.hotelId, t.receivedAt),
    check(
      "booking_emails_outcome_known",
      sql`${t.outcome} in ('unread', 'booked', 'updated', 'not_ours', 'not_a_booking', 'check')`,
    ),
  ],
);

// The email addresses that sign in for a hotel, lowercase. The admin adds
// one by inviting it. Each address signs in for one hotel.
export const hotelEmails = pgTable("hotel_emails", {
  email: text("email").primaryKey(),
  hotelId: uuid("hotel_id")
    .notNull()
    .references(() => hotels.id),
  createdAt: createdAt(),
});

// Each sign-in email: a link and a 6-digit code, both kept only as hashes.
// Either one signs in once, for a short while.
export const signInRequests = pgTable(
  "sign_in_requests",
  {
    id: uuid("id").primaryKey(),
    email: text("email")
      .notNull()
      .references(() => hotelEmails.email),
    linkHash: text("link_hash").notNull().unique(),
    codeHash: text("code_hash").notNull(),
    // How often a code was typed for it, right or wrong.
    codeTries: integer("code_tries").notNull().default(0),
    createdAt: createdAt(),
    // When it signed someone in, or a newer email replaced it.
    usedAt: timestamp("used_at", { withTimezone: true }),
  },
  (t) => [index("sign_in_requests_email_created").on(t.email, t.createdAt)],
);

// The devices a hotel is signed in on. The device keeps the token in a
// cookie; only its hash is kept here.
export const hotelSessions = pgTable("hotel_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  email: text("email")
    .notNull()
    .references(() => hotelEmails.email),
  createdAt: createdAt(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

// How far each mailbox's emails have been fetched. The next fetch starts
// there, in case the webhook missed some.
export const emailFetches = pgTable("email_fetches", {
  mailbox: text("mailbox").primaryKey(),
  fetchedUpTo: timestamp("fetched_up_to", { withTimezone: true }).notNull(),
});

// A hotel's fact sheet (CRE-22): what the AI read on the hotel's own website,
// for creators' assistant to answer followers' questions from. The AI reads
// the website again about once a month; the hotel fixes what's wrong on its
// own page. One per hotel; its facts are in hotel_facts.
export const factSheets = pgTable("fact_sheets", {
  hotelId: uuid("hotel_id")
    .primaryKey()
    .references(() => hotels.id),
  // Like Lisbon and Portugal, as the AI read them or the hotel typed them.
  town: text("town"),
  country: text("country"),
  // The town and country were typed by hand, so a re-read keeps them.
  placeFixedByHotel: boolean("place_fixed_by_hotel").notNull().default(false),
  // The website as it was last read, like https://hotel-alpina.ch/.
  website: text("website"),
  // When the AI last read the website, and when it last tried, whether or
  // not that worked.
  readAt: timestamp("read_at", { withTimezone: true }),
  triedAt: timestamp("tried_at", { withTimezone: true }),
  // Why the last try didn't work, safe to show the hotel. Empty when it did.
  problem: text("problem"),
  // A read has been going on since then. One takes a minute or two at most,
  // so after 10 minutes it has stopped and the website can be read again.
  readingSince: timestamp("reading_since", { withTimezone: true }),
  createdAt: createdAt(),
});

// The facts on a hotel's fact sheet. A re-read replaces the AI's facts, but
// keeps the ones the hotel or the admin added, changed or removed.
export const hotelFacts = pgTable(
  "hotel_facts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hotelId: uuid("hotel_id")
      .notNull()
      .references(() => hotels.id),
    topic: text("topic").$type<FactTopic>().notNull(),
    // One or two short sentences, in English.
    text: text("text").notNull(),
    // The page it came from. Empty when the hotel typed it.
    sourceUrl: text("source_url"),
    // The hotel or the admin added or changed it, so a re-read keeps it.
    fixedByHotel: boolean("fixed_by_hotel").notNull().default(false),
    // What the AI wrote, when the hotel or the admin changed or removed one
    // of the AI's facts, so a re-read doesn't bring the same fact back.
    aiText: text("ai_text"),
    // Removed by hand. It's kept only for the re-read; the bot never sees it.
    removed: boolean("removed").notNull().default(false),
    // The order the AI wrote them in; the hotel's own come after.
    position: integer("position").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("hotel_facts_hotel").on(t.hotelId),
    check(
      "hotel_facts_topic_known",
      sql`${t.topic} in ('location', 'getting_there', 'rooms', 'breakfast', 'pets', 'kids', 'parking', 'pool_spa', 'check_in_out', 'prices', 'other')`,
    ),
  ],
);
