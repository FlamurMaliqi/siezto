import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "@/db";
import { bookingEmails, bookings, type EmailOutcome, emailCopies, emailFetches } from "@/db/schema";
import { connects } from "@/lib/booking-systems";
import {
  type BookingEmailReader,
  type EmailReading,
  EmailReadingError,
  type Mailbox,
  type ReceivedEmail,
} from "@/lib/email-copies";
import { htmlToText } from "@/lib/email-copies/html-to-text";
import { addBooking, changeBooking, findBookingByReference, setBookingStatus } from "./bookings";
import { InputError, isUuid } from "./errors";
import { getHotel } from "./hotels";
import { listCodesForHotel } from "./links";

// Booking emails that hotels copy to Creator Links: each hotel's address,
// taking the emails in, and turning what the AI reads in them into bookings.
// Only bookings with one of the hotel's creator codes count. Nothing here is
// about one email service, booking system or AI: those sit behind Mailbox
// and BookingEmailReader in src/lib/email-copies/.

// Fetching asks for a little more than the gap, in case the clocks differ.
const fetchOverlapMs = 60 * 60 * 1000;
// A booking email is much shorter. Longer ones go to the check-by-hand list.
const maxTextLength = 100_000;

export async function getEmailCopies(db: Db, hotelId: string) {
  const [row] = await db.select().from(emailCopies).where(eq(emailCopies.hotelId, hotelId));
  return row ?? null;
}

// Gives the hotel its address, or opens the one it had again.
export async function turnOnEmailCopies(db: Db, hotelId: string) {
  const hotel = await getHotel(db, hotelId);
  if (!hotel) throw new InputError("That hotel doesn't exist.");
  if (connects(hotel.bookingSystem)) throw new InputError("This hotel's booking system reports its bookings itself.");
  await db
    .insert(emailCopies)
    .values({ hotelId, token: newToken() })
    .onConflictDoUpdate({ target: emailCopies.hotelId, set: { turnedOnAt: new Date(), turnedOffAt: null } });
}

export async function turnOffEmailCopies(db: Db, hotelId: string) {
  await db
    .update(emailCopies)
    .set({ turnedOffAt: new Date() })
    .where(and(eq(emailCopies.hotelId, hotelId), isNull(emailCopies.turnedOffAt)));
}

// Keeps an email for the hotel whose address it was sent to. Answers its id
// here, or null when it's dropped: no hotel with copies on has that
// address, or the email is already here.
export async function takeInEmail(db: Db, email: ReceivedEmail): Promise<string | null> {
  if (!email.token) return null;
  const [copies] = await db
    .select({ hotelId: emailCopies.hotelId })
    .from(emailCopies)
    .where(and(eq(emailCopies.token, email.token), isNull(emailCopies.turnedOffAt)));
  if (!copies) return null;
  const [row] = await db
    .insert(bookingEmails)
    .values({
      hotelId: copies.hotelId,
      messageId: email.id,
      fromAddress: email.from,
      toAddress: email.to,
      subject: email.subject,
      sentAt: email.sentAt,
      textBody: email.text,
      htmlBody: email.html,
    })
    .onConflictDoNothing({ target: bookingEmails.messageId })
    .returning({ id: bookingEmails.id });
  return row?.id ?? null;
}

// Fetches the emails that came in since the last fetch, in case the webhook
// missed some or the site isn't online yet. Then reads every email not read
// yet, when there's an AI to read them.
export async function fetchEmails(db: Db, mailbox: Mailbox, reader: BookingEmailReader | null) {
  const startedAt = new Date();
  const [state] = await db.select().from(emailFetches).where(eq(emailFetches.mailbox, mailbox.name));
  const listed = await mailbox.listSince(state ? new Date(state.fetchedUpTo.getTime() - fetchOverlapMs) : null);

  const open = await db.select({ token: emailCopies.token }).from(emailCopies).where(isNull(emailCopies.turnedOffAt));
  const tokens = new Set(open.map((row) => row.token));
  const wanted = listed.filter((email) => email.token && tokens.has(email.token)).map((email) => email.id);
  const known = wanted.length
    ? await db.select({ id: bookingEmails.messageId }).from(bookingEmails).where(inArray(bookingEmails.messageId, wanted))
    : [];
  let fetched = 0;
  for (const id of wanted.filter((id) => !known.some((row) => row.id === id))) {
    if (await takeInEmail(db, await mailbox.fetch(id))) fetched++;
  }

  await db
    .insert(emailFetches)
    .values({ mailbox: mailbox.name, fetchedUpTo: startedAt })
    .onConflictDoUpdate({ target: emailFetches.mailbox, set: { fetchedUpTo: startedAt } });
  return { fetched, ...(reader ? await readNewEmails(db, reader) : { read: 0, failed: 0 }) };
}

// Reads every email not read yet, also the ones whose reading failed before.
export async function readNewEmails(db: Db, reader: BookingEmailReader) {
  const unread = await db
    .select({ id: bookingEmails.id })
    .from(bookingEmails)
    .where(eq(bookingEmails.outcome, "unread"))
    .orderBy(asc(bookingEmails.receivedAt));
  let failed = 0;
  for (const { id } of unread) {
    if (!(await readEmail(db, reader, id))) failed++;
  }
  return { read: unread.length - failed, failed };
}

type Result = { outcome: EmailOutcome; note: string; bookingId?: string };

const check = (note: string): Result => ({ outcome: "check", note });

// Has the AI read one email and records what came of it. Answers false when
// reading failed this time, so the email is read again later.
export async function readEmail(db: Db, reader: BookingEmailReader, emailId: string): Promise<boolean> {
  const [email] = await db
    .select()
    .from(bookingEmails)
    .where(and(eq(bookingEmails.id, emailId), eq(bookingEmails.outcome, "unread")));
  if (!email) return true;

  const text = email.htmlBody.trim() ? htmlToText(email.htmlBody) : email.textBody.trim();
  let reading: EmailReading | null = null;
  let failure: Result | null = null;
  if (text.length > maxTextLength) {
    failure = check("The email is too long to be a booking email.");
  } else {
    try {
      reading = await reader.read({ from: email.fromAddress, subject: email.subject, text });
    } catch (error) {
      if (!(error instanceof EmailReadingError)) throw error;
      if (error.tryAgain) {
        await db.update(bookingEmails).set({ note: error.message }).where(eq(bookingEmails.id, email.id));
        return false;
      }
      failure = check(error.message);
    }
  }

  await db.transaction(async (tx) => {
    // Another fetch may have read it meanwhile.
    const [still] = await tx
      .select({ id: bookingEmails.id })
      .from(bookingEmails)
      .where(and(eq(bookingEmails.id, email.id), eq(bookingEmails.outcome, "unread")))
      .for("update");
    if (!still) return;
    const result = reading ? await record(tx, email.hotelId, `${email.subject}\n${text}`, reading) : failure;
    if (!result) return;
    await tx
      .update(bookingEmails)
      .set({ reading, readAt: new Date(), outcome: result.outcome, note: result.note, bookingId: result.bookingId ?? null })
      .where(eq(bookingEmails.id, email.id));
  });
  return true;
}

// Turns what the AI read into a booking, a change or a cancellation, through
// the same booking functions the admin uses. Only bookings with one of the
// hotel's creator codes count, retired codes too.
async function record(db: Db, hotelId: string, emailText: string, reading: EmailReading): Promise<Result> {
  if (reading.kind === "not_a_booking") {
    return reading.sure ? { outcome: "not_a_booking", note: "Not about a booking." } : check(doubts(reading));
  }
  if (!reading.sure) return check(doubts(reading));

  // The AI copies what the email says, so what it found has to be in there.
  const squashed = squash(emailText);
  const reference = reading.reference?.trim();
  if (!reference) return check("The AI found no booking reference.");
  if (!squashed.includes(squash(reference))) return check(`The AI read the reference ${reference}, but the email doesn't say it.`);
  const writtenCode = reading.code?.trim() || null;
  if (writtenCode && !squashed.includes(squash(writtenCode))) {
    return check(`The AI read the code ${writtenCode}, but the email doesn't say it.`);
  }

  const code = writtenCode
    ? (await listCodesForHotel(db, hotelId)).find((hotelCode) => hotelCode.code === writtenCode.toUpperCase())
    : undefined;
  const existing = await findBookingByReference(db, hotelId, reference);

  if (reading.kind === "cancellation") {
    if (!existing) return { outcome: "not_ours", note: "Cancels a booking without a creator's code." };
    if (existing.status !== "cancelled") {
      await setBookingStatus(db, { hotelId, bookingId: existing.id, status: "cancelled" });
    }
    return { outcome: "updated", note: "Cancelled the booking.", bookingId: existing.id };
  }

  // A new booking or a change. A change to a booking that isn't here yet is
  // booked, in case the first email got lost.
  if (writtenCode && !code) {
    return existing
      ? check(`The booking now shows the code ${writtenCode}, which isn't one of this hotel's creator codes.`)
      : { outcome: "not_ours", note: `Its code ${writtenCode} isn't one of this hotel's creator codes.` };
  }
  if (!existing && !code) return { outcome: "not_ours", note: "No creator's code." };
  const stay = readStay(reading);
  if (typeof stay === "string") return check(stay);

  if (existing) {
    await changeBooking(db, { hotelId, bookingId: existing.id, ...stay, codeId: code?.id });
    return { outcome: "updated", note: "Updated the booking.", bookingId: existing.id };
  }
  if (!code) return { outcome: "not_ours", note: "No creator's code." };
  const booking = await addBooking(db, {
    hotelId,
    codeId: code.id,
    reference,
    ...stay,
    status: "confirmed",
    source: "email",
  });
  return { outcome: "booked", note: `Booked with ${code.code}.`, bookingId: booking.id };
}

// The stay and amounts as the bookings table keeps them, or what's wrong.
function readStay(reading: EmailReading) {
  const currency = reading.currency?.trim().toUpperCase() ?? "";
  const missing = [
    !isDate(reading.checkIn) && "check-in",
    !isDate(reading.checkOut) && "check-out",
    reading.roomPrice === null && "room price",
    reading.extrasPrice === null && "extras",
    !/^[A-Z]{3}$/.test(currency) && "currency",
  ].filter((field) => field !== false);
  if (missing.length > 0) return `The AI couldn't read the ${missing.join(", ")}.`;
  const checkIn = reading.checkIn ?? "";
  const checkOut = reading.checkOut ?? "";
  if (checkOut <= checkIn) return "The AI read a check-out that isn't after the check-in.";
  const roomCents = Math.round((reading.roomPrice ?? 0) * 100);
  const extrasCents = Math.round((reading.extrasPrice ?? 0) * 100);
  if (roomCents < 0 || extrasCents < 0 || roomCents + extrasCents > 100_000_000) {
    return "The AI read a price that can't be right.";
  }
  return { checkIn, checkOut, currency, amountCents: roomCents + extrasCents, extrasCents };
}

function isDate(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
}

function doubts(reading: EmailReading) {
  return reading.doubts?.trim() || "The AI isn't sure what the email says.";
}

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, "");

// 12 letters and digits, without ones that look alike: unguessable, and
// still easy to type into a booking system.
function newToken() {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  return [...randomBytes(12)].map((byte) => alphabet[byte % alphabet.length]).join("");
}

// The admin's view.

export async function listEmailsForHotel(db: Db, hotelId: string, limit = 50) {
  return db
    .select({
      id: bookingEmails.id,
      receivedAt: bookingEmails.receivedAt,
      fromAddress: bookingEmails.fromAddress,
      subject: bookingEmails.subject,
      outcome: bookingEmails.outcome,
      note: bookingEmails.note,
      checkedAt: bookingEmails.checkedAt,
      bookingReference: bookings.reference,
    })
    .from(bookingEmails)
    .leftJoin(bookings, eq(bookings.id, bookingEmails.bookingId))
    .where(eq(bookingEmails.hotelId, hotelId))
    .orderBy(desc(bookingEmails.receivedAt))
    .limit(limit);
}

// The emails someone has to check by hand, oldest first.
export async function listEmailsToCheck(db: Db, hotelId: string) {
  return db
    .select({
      id: bookingEmails.id,
      receivedAt: bookingEmails.receivedAt,
      subject: bookingEmails.subject,
      note: bookingEmails.note,
    })
    .from(bookingEmails)
    .where(
      and(eq(bookingEmails.hotelId, hotelId), eq(bookingEmails.outcome, "check"), isNull(bookingEmails.checkedAt)),
    )
    .orderBy(asc(bookingEmails.receivedAt));
}

export async function getEmail(db: Db, hotelId: string, emailId: string) {
  if (!isUuid(emailId)) return null;
  const [row] = await db
    .select({ email: bookingEmails, bookingReference: bookings.reference })
    .from(bookingEmails)
    .leftJoin(bookings, eq(bookings.id, bookingEmails.bookingId))
    .where(and(eq(bookingEmails.id, emailId), eq(bookingEmails.hotelId, hotelId)));
  return row ? { ...row.email, bookingReference: row.bookingReference } : null;
}

export async function markEmailChecked(db: Db, hotelId: string, emailId: string) {
  if (!isUuid(emailId)) throw new InputError("That email doesn't exist.");
  await db
    .update(bookingEmails)
    .set({ checkedAt: new Date() })
    .where(and(eq(bookingEmails.id, emailId), eq(bookingEmails.hotelId, hotelId), isNull(bookingEmails.checkedAt)));
}

// For each of the hotel's bookings an email recorded or changed: its latest email.
export async function latestEmailPerBooking(db: Db, hotelId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ bookingId: bookingEmails.bookingId, id: bookingEmails.id })
    .from(bookingEmails)
    .where(and(eq(bookingEmails.hotelId, hotelId), isNotNull(bookingEmails.bookingId)))
    .orderBy(asc(bookingEmails.receivedAt));
  return new Map(rows.map((row) => [row.bookingId ?? "", row.id]));
}
