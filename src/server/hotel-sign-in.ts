import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, asc, count, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { hotelEmails, hotelSessions, hotels, signInRequests } from "@/db/schema";
import type { Mailer } from "./email";
import { InputError, isUuid } from "./errors";
import { keyedHash } from "./secrets";

// How hotels sign in (decided 2026-11-20): no password. The hotel types its
// email, and if the address belongs to a hotel, it gets one email with a link
// and a 6-digit code. The link signs in on the device it's opened on; the
// code is for reading the email on one device and signing in on another.
// Either works once, for a short while, and a newer email replaces the one
// before. The device then stays signed in for 30 days. Only the admin adds
// addresses, by inviting them: there's no public sign-up yet.

export const signInRules = {
  validMinutes: 15,
  maxCodeTries: 5,
  emailsPerHour: 5,
  sessionDays: 30,
};

const minute = 60_000;
const day = 24 * 60 * minute;

export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  return email.length <= 254 && z.email().safeParse(email).success ? email : null;
}

export async function listHotelEmails(db: Db, hotelId: string): Promise<string[]> {
  if (!isUuid(hotelId)) return [];
  const rows = await db
    .select({ email: hotelEmails.email })
    .from(hotelEmails)
    .where(eq(hotelEmails.hotelId, hotelId))
    .orderBy(asc(hotelEmails.createdAt));
  return rows.map((row) => row.email);
}

// The admin lets an address sign in for a hotel and sends it a sign-in
// email. Not limited per hour: only the admin can invite.
export async function inviteHotelEmail(
  db: Db,
  mailer: Mailer,
  input: { hotelId: string; email: string; baseUrl: string },
  now = new Date(),
) {
  const email = normalizeEmail(input.email);
  if (!email) throw new InputError("Check the email address.");
  const [hotel] = isUuid(input.hotelId)
    ? await db.select({ id: hotels.id, name: hotels.name }).from(hotels).where(eq(hotels.id, input.hotelId))
    : [];
  if (!hotel) throw new InputError("That hotel doesn't exist.");
  await db.insert(hotelEmails).values({ email, hotelId: hotel.id }).onConflictDoNothing();
  const [owner] = await db.select({ hotelId: hotelEmails.hotelId }).from(hotelEmails).where(eq(hotelEmails.email, email));
  if (owner?.hotelId !== hotel.id) throw new InputError("That email already signs in for another hotel.");
  await sendSignInEmail(db, mailer, { email, hotelName: hotel.name, baseUrl: input.baseUrl, invite: true }, now);
}

// Someone typed an email on the sign-in page. It answers nothing, so the page
// says the same whatever the address: nobody can find out which addresses
// belong to hotels. Past the hourly limit, nothing more is sent.
export async function requestSignIn(db: Db, mailer: Mailer, input: { email: string; baseUrl: string }, now = new Date()) {
  const email = normalizeEmail(input.email);
  if (!email) return;
  const [login] = await db
    .select({ hotelName: hotels.name })
    .from(hotelEmails)
    .innerJoin(hotels, eq(hotels.id, hotelEmails.hotelId))
    .where(eq(hotelEmails.email, email));
  if (!login) return;
  const [{ sent }] = await db
    .select({ sent: count() })
    .from(signInRequests)
    .where(and(eq(signInRequests.email, email), gt(signInRequests.createdAt, new Date(now.getTime() - 60 * minute))));
  if (sent >= signInRules.emailsPerHour) return;
  await sendSignInEmail(db, mailer, { email, hotelName: login.hotelName, baseUrl: input.baseUrl, invite: false }, now);
}

async function sendSignInEmail(
  db: Db,
  mailer: Mailer,
  input: { email: string; hotelName: string; baseUrl: string; invite: boolean },
  now: Date,
) {
  const id = randomUUID();
  const link = randomBytes(32).toString("base64url");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.transaction(async (tx) => {
    // Emails older than the hourly limit aren't needed anymore.
    await tx.delete(signInRequests).where(lt(signInRequests.createdAt, new Date(now.getTime() - day)));
    // A newer email replaces the ones before it.
    await tx
      .update(signInRequests)
      .set({ usedAt: now })
      .where(and(eq(signInRequests.email, input.email), isNull(signInRequests.usedAt)));
    await tx
      .insert(signInRequests)
      .values({ id, email: input.email, linkHash: hashToken(link), codeHash: hashCode(id, code), createdAt: now });
  });

  const base = input.baseUrl.replace(/\/+$/, "");
  const linkUrl = `${base}/hotel/sign-in/link/${link}`;
  const lasts = `The link and the code work once, for ${signInRules.validMinutes} minutes.`;
  await mailer.send(
    input.invite
      ? {
          to: input.email,
          subject: `Set up Creator Links for ${input.hotelName}`,
          text: [
            "Hello,",
            `You're invited to set up Creator Links for ${input.hotelName}. It takes about 10 minutes.`,
            `Open this link to start:\n${linkUrl}`,
            `Or go to ${base}/hotel/sign-in/code and type this code: ${code}`,
            `${lasts} After that, ask for a new one at ${base}/hotel/sign-in.`,
          ].join("\n\n"),
        }
      : {
          to: input.email,
          subject: "Sign in to Creator Links",
          text: [
            "Hello,",
            `Open this link to sign in to Creator Links for ${input.hotelName}:\n${linkUrl}`,
            `Reading this on another device? Type this code where you asked to sign in: ${code}`,
            `${lasts} If you didn't ask to sign in, you can ignore this email.`,
          ].join("\n\n"),
        },
  );
}

// For the link's page: which hotel it signs in for, without using it up, so
// email scanners that open links can't spend it. Null when it's no good.
export async function peekSignInLink(db: Db, link: string, now = new Date()): Promise<{ hotelName: string } | null> {
  const [row] = await db
    .select({ hotelName: hotels.name })
    .from(signInRequests)
    .innerJoin(hotelEmails, eq(hotelEmails.email, signInRequests.email))
    .innerJoin(hotels, eq(hotels.id, hotelEmails.hotelId))
    .where(and(eq(signInRequests.linkHash, hashToken(link)), live(now)));
  return row ?? null;
}

// Answers the new session's token, or null when the link is no good.
export async function signInWithLink(db: Db, link: string, now = new Date()): Promise<string | null> {
  const [used] = await db
    .update(signInRequests)
    .set({ usedAt: now })
    .where(and(eq(signInRequests.linkHash, hashToken(link)), live(now)))
    .returning({ email: signInRequests.email });
  return used ? startSession(db, used.email, now) : null;
}

// Answers the new session's token, or null when the code is wrong, used,
// too old, or tried too often. The answer doesn't say which.
export async function signInWithCode(db: Db, input: { email: string; code: string }, now = new Date()) {
  const email = normalizeEmail(input.email);
  const code = input.code.replace(/\s/g, "");
  if (!email || !/^\d{6}$/.test(code)) return null;
  // Counts the try before checking it, so tries sent at once can't pass the limit.
  const tried = await db
    .update(signInRequests)
    .set({ codeTries: sql`${signInRequests.codeTries} + 1` })
    .where(and(eq(signInRequests.email, email), live(now), lt(signInRequests.codeTries, signInRules.maxCodeTries)))
    .returning({ id: signInRequests.id, codeHash: signInRequests.codeHash });
  const request = tried.find((row) => sameHash(row.codeHash, hashCode(row.id, code)));
  if (!request) return null;
  const [used] = await db
    .update(signInRequests)
    .set({ usedAt: now })
    .where(and(eq(signInRequests.id, request.id), isNull(signInRequests.usedAt)))
    .returning({ id: signInRequests.id });
  return used ? startSession(db, email, now) : null;
}

// The hotel a device is signed in for, or null.
export async function signedInHotel(
  db: Db,
  token: string | undefined,
  now = new Date(),
): Promise<{ hotelId: string; email: string } | null> {
  if (!token) return null;
  const [row] = await db
    .select({ hotelId: hotelEmails.hotelId, email: hotelSessions.email })
    .from(hotelSessions)
    .innerJoin(hotelEmails, eq(hotelEmails.email, hotelSessions.email))
    .where(and(eq(hotelSessions.tokenHash, hashToken(token)), gt(hotelSessions.expiresAt, now)));
  return row ?? null;
}

export async function signOut(db: Db, token: string | undefined) {
  if (token) await db.delete(hotelSessions).where(eq(hotelSessions.tokenHash, hashToken(token)));
}

async function startSession(db: Db, email: string, now: Date): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.delete(hotelSessions).where(lt(hotelSessions.expiresAt, now));
  await db.insert(hotelSessions).values({
    tokenHash: hashToken(token),
    email,
    createdAt: now,
    expiresAt: new Date(now.getTime() + signInRules.sessionDays * day),
  });
  return token;
}

// Not used yet, and not older than the time a link and code last.
function live(now: Date) {
  return and(
    isNull(signInRequests.usedAt),
    gt(signInRequests.createdAt, new Date(now.getTime() - signInRules.validMinutes * minute)),
  );
}

// Links and session tokens are long random texts, so a plain hash is enough.
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

// A 6-digit code isn't: its hash needs the server's key.
function hashCode(requestId: string, code: string): string {
  return keyedHash(`${requestId}:${code}`);
}

function sameHash(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
