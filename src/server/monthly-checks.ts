import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { billedMonths, bookings, type CheckMark, codes, hotels, monthlyCheckBookings, monthlyChecks } from "@/db/schema";
import { bookingSystems, isBookingSystem } from "@/lib/booking-systems";
import {
  billingDay,
  checkOutReported,
  formatDay,
  formatMonth,
  markingDeadline,
  monthBefore,
  today,
} from "@/lib/commission";
import { billMonth, checkOutReportedSql, dueForBill } from "./billing";
import type { Email, Mailer } from "./email";
import { InputError, isUuid } from "./errors";

// The hotel's monthly check. Before last month is billed, each hotel with a
// check email gets a link to its creator bookings on that bill, and marks the
// ones that were cancelled or where the guest didn't come. Anything not
// marked counts as a stay. The dates are in src/lib/commission.ts.

// Does what's due on this day, and answers what it did:
// - from the 1st to the 7th, sends each hotel its list for last month's bill,
//   unless it went out already (a hotel whose email was added on the 3rd
//   gets it on the 3rd);
// - from the 8th, bills last month, unless it's billed already.
// Safe to run more than once a day: no list goes out twice, no month is billed twice.
export async function runDueToday(db: Db, mailer: Mailer, baseUrl: string, onDay = today()) {
  const month = monthBefore(onDay);
  if (onDay <= markingDeadline(month)) {
    return { month, ...(await sendLists(db, mailer, baseUrl, month)), billed: false };
  }
  return { month, sent: 0, problems: [], billed: await billUnlessBilled(db, month, onDay) };
}

async function sendLists(db: Db, mailer: Mailer, baseUrl: string, month: string) {
  // A month billed already, for example by hand, has nothing left to check.
  if (await isBilled(db, month)) return { sent: 0, problems: [] };
  const hotelsToCheck = await db
    .select({ id: hotels.id, name: hotels.name, checkEmail: hotels.checkEmail })
    .from(hotels)
    .where(isNotNull(hotels.checkEmail))
    .orderBy(asc(hotels.name));
  let sent = 0;
  const problems: string[] = [];
  for (const { id, name, checkEmail } of hotelsToCheck) {
    if (!checkEmail) continue;
    try {
      if (await sendList(db, mailer, baseUrl, { id, name, checkEmail }, month)) sent++;
    } catch (error) {
      problems.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { sent, problems };
}

// Makes the hotel's list, once, and emails the link, once. A list with
// nothing on it isn't sent: there's nothing to check.
async function sendList(
  db: Db,
  mailer: Mailer,
  baseUrl: string,
  hotel: { id: string; name: string; checkEmail: string },
  month: string,
): Promise<boolean> {
  const { check, bookingCount } = await makeList(db, hotel.id, month);
  if (check.sentAt || bookingCount === 0) return false;
  // Taken before sending, so two runs at the same time don't both send it.
  const [taken] = await db
    .update(monthlyChecks)
    .set({ sentAt: new Date(), sentTo: hotel.checkEmail })
    .where(and(eq(monthlyChecks.id, check.id), isNull(monthlyChecks.sentAt)))
    .returning({ id: monthlyChecks.id });
  if (!taken) return false;
  try {
    await mailer.send(
      listEmail({ hotel, month, bookingCount, link: `${baseUrl.replace(/\/+$/, "")}/check/${check.token}` }),
    );
  } catch (error) {
    // Not sent, so the next run tries again.
    await db.update(monthlyChecks).set({ sentAt: null, sentTo: null }).where(eq(monthlyChecks.id, check.id));
    throw error;
  }
  return true;
}

// The hotel's list for the month, made the first time from what the bill
// would take in at that moment, and kept as it is after that.
async function makeList(db: Db, hotelId: string, month: string) {
  return db.transaction(async (tx) => {
    const existing = await findList(tx, hotelId, month);
    if (existing) return existing;
    // Before the list exists: after, the bill only takes in what's on it.
    const due = await dueForBill(tx, month, hotelId);
    const [made] = await tx
      .insert(monthlyChecks)
      .values({ hotelId, month, token: randomBytes(32).toString("base64url") })
      .onConflictDoNothing()
      .returning();
    if (!made) {
      // Another run made it just now.
      const other = await findList(tx, hotelId, month);
      if (!other) throw new Error(`The list for ${month} went missing.`);
      return other;
    }
    if (due.length > 0) {
      await tx.insert(monthlyCheckBookings).values(due.map((booking) => ({ checkId: made.id, bookingId: booking.bookingId })));
    }
    return { check: made, bookingCount: due.length };
  });
}

async function findList(db: Db, hotelId: string, month: string) {
  const [check] = await db
    .select()
    .from(monthlyChecks)
    .where(and(eq(monthlyChecks.hotelId, hotelId), eq(monthlyChecks.month, month)));
  if (!check) return null;
  const [{ bookingCount }] = await db
    .select({ bookingCount: count() })
    .from(monthlyCheckBookings)
    .where(eq(monthlyCheckBookings.checkId, check.id));
  return { check, bookingCount };
}

function listEmail(input: {
  hotel: { name: string; checkEmail: string };
  month: string;
  bookingCount: number;
  link: string;
}): Email {
  const deadline = formatDay(markingDeadline(input.month));
  const bookingsText = input.bookingCount === 1 ? "1 booking" : `${input.bookingCount} bookings`;
  return {
    to: input.hotel.checkEmail,
    subject: `Your creator bookings for ${formatMonth(input.month)}: anything to mark by ${deadline}?`,
    text: [
      `Hello ${input.hotel.name},`,
      `Your bill for ${formatMonth(input.month)} has ${bookingsText} made with a creator's code. Here's the list:`,
      input.link,
      `If a booking was cancelled or the guest didn't come, mark it there by ${deadline}. A marked booking costs you nothing. Everything you don't mark counts as a stay, so if everything is right, you don't need to do anything.`,
      `The bill goes out on ${formatDay(billingDay(input.month))}. The link is just for ${input.hotel.name} and works without logging in, so please don't share it.`,
      "Creator Links",
    ].join("\n\n"),
  };
}

async function billUnlessBilled(db: Db, month: string, onDay: string): Promise<boolean> {
  if (await isBilled(db, month)) return false;
  try {
    await billMonth(db, month, onDay);
    return true;
  } catch (error) {
    // Another run billed it just now.
    if (error instanceof InputError && (await isBilled(db, month))) return false;
    throw error;
  }
}

async function isBilled(db: Db, month: string): Promise<boolean> {
  const [billed] = await db.select().from(billedMonths).where(eq(billedMonths.month, month));
  return billed !== undefined;
}

// The secret in a hotel's link: 32 random bytes, as base64url.
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

async function findCheck(db: Db, token: string) {
  if (!tokenPattern.test(token)) return null;
  const [check] = await db
    .select({ id: monthlyChecks.id, month: monthlyChecks.month, hotelName: hotels.name })
    .from(monthlyChecks)
    .innerJoin(hotels, eq(hotels.id, monthlyChecks.hotelId))
    .where(eq(monthlyChecks.token, token));
  return check ?? null;
}

// The booking system's name for the hotel, from a booking's source.
function systemLabel(source: string): string {
  return isBookingSystem(source) ? bookingSystems[source].label : source;
}

// The hotel's list, opened with the secret in its link. Null when the link
// is wrong. After the deadline it's closed and shows no bookings anymore.
// A booking whose check-out the booking system reported names that system
// in checkOutReportedBy: it counts as a stay whatever the hotel marked.
export async function getCheck(db: Db, token: string, onDay = today()) {
  const check = await findCheck(db, token);
  if (!check) return null;
  const deadline = markingDeadline(check.month);
  const open = onDay <= deadline;
  const listed = open
    ? await db
        .select({
          id: bookings.id,
          reference: bookings.reference,
          checkIn: bookings.checkIn,
          checkOut: bookings.checkOut,
          roomCents: sql<number>`greatest(${bookings.amountCents} - ${bookings.extrasCents}, 0)`.mapWith(Number),
          currency: bookings.currency,
          code: codes.code,
          mark: monthlyCheckBookings.mark,
          status: bookings.status,
          source: bookings.source,
        })
        .from(monthlyCheckBookings)
        .innerJoin(bookings, eq(bookings.id, monthlyCheckBookings.bookingId))
        .leftJoin(codes, eq(codes.id, bookings.codeId))
        .where(eq(monthlyCheckBookings.checkId, check.id))
        .orderBy(asc(bookings.checkIn), asc(bookings.reference))
    : [];
  return {
    hotelName: check.hotelName,
    month: check.month,
    deadline,
    open,
    bookings: listed.map(({ status, source, ...booking }) => ({
      ...booking,
      checkOutReportedBy: checkOutReported({ status, source }) ? systemLabel(source) : null,
    })),
  };
}

// Marks a booking on the hotel's list, or takes the mark off (null). Only
// for bookings on that list, only until the deadline, and not once the
// booking system reported the check-out: then it counts as a stay.
export async function markBooking(
  db: Db,
  input: { token: string; bookingId: string; mark: CheckMark | null },
  onDay = today(),
) {
  const check = await findCheck(db, input.token);
  if (!check) throw new InputError("This link doesn't work.");
  const deadline = markingDeadline(check.month);
  if (onDay > deadline) throw new InputError(`This check closed on ${formatDay(deadline)}.`);
  const onList = and(eq(monthlyCheckBookings.checkId, check.id), eq(monthlyCheckBookings.bookingId, input.bookingId));
  const [listed] = isUuid(input.bookingId)
    ? await db
        .select({ status: bookings.status, source: bookings.source })
        .from(monthlyCheckBookings)
        .innerJoin(bookings, eq(bookings.id, monthlyCheckBookings.bookingId))
        .where(onList)
    : [];
  if (!listed) throw new InputError("That booking isn't on this list.");
  if (checkOutReported(listed)) {
    throw new InputError(`${systemLabel(listed.source)} reported that the guest checked out, so this booking counts as a stay.`);
  }
  await db
    .update(monthlyCheckBookings)
    .set({ mark: input.mark, markedAt: input.mark ? new Date() : null })
    .where(onList);
}

// Where each hotel's check stands, newest month first.
export async function listChecks(db: Db) {
  return db
    .select({
      id: monthlyChecks.id,
      hotelId: monthlyChecks.hotelId,
      hotelName: hotels.name,
      month: monthlyChecks.month,
      token: monthlyChecks.token,
      sentAt: monthlyChecks.sentAt,
      sentTo: monthlyChecks.sentTo,
      bookingCount: count(monthlyCheckBookings.bookingId),
      // Only the marks that count: not on bookings whose check-out the booking system reported.
      markedCount: count(
        sql`case when ${monthlyCheckBookings.mark} is not null and not ${checkOutReportedSql()} then 1 end`,
      ),
    })
    .from(monthlyChecks)
    .innerJoin(hotels, eq(hotels.id, monthlyChecks.hotelId))
    .leftJoin(monthlyCheckBookings, eq(monthlyCheckBookings.checkId, monthlyChecks.id))
    .leftJoin(bookings, eq(bookings.id, monthlyCheckBookings.bookingId))
    .groupBy(monthlyChecks.id, hotels.name)
    .orderBy(desc(monthlyChecks.month), asc(hotels.name));
}
