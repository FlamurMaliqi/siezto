import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { hotelEmails, hotelSessions, hotels, signInRequests } from "@/db/schema";
import type { Mailer } from "./email";
import { InputError, isUuid } from "./errors";
import { normalizeEmail, signInFor } from "./sign-in";

// How hotels sign in (decided 2026-11-20): no password, an email with a link
// and a 6-digit code, then 30 days on that device. The rules are in
// sign-in.ts, shared with creators; this file says which addresses sign in
// for which hotel, and what the emails say.

export { normalizeEmail, signInRules } from "./sign-in";

const hotelSignIn = signInFor({
  requests: signInRequests,
  sessions: hotelSessions,
  path: "/hotel",
  async account(db, email) {
    const [row] = await db
      .select({ id: hotels.id, name: hotels.name })
      .from(hotelEmails)
      .innerJoin(hotels, eq(hotels.id, hotelEmails.hotelId))
      .where(eq(hotelEmails.email, email));
    return row ?? null;
  },
  inviteEmail: (email) => ({
    to: email.to,
    subject: `Set up Creator Links for ${email.name}`,
    text: [
      "Hello,",
      `You're invited to set up Creator Links for ${email.name}. It takes about 10 minutes.`,
      `Open this link to start:\n${email.linkUrl}`,
      `Or go to ${email.codeUrl} and type this code: ${email.code}`,
      `${email.lasts} After that, ask for a new one at ${email.signInUrl}.`,
    ].join("\n\n"),
  }),
  signInEmail: (email) => ({
    to: email.to,
    subject: "Sign in to Creator Links",
    text: [
      "Hello,",
      `Open this link to sign in to Creator Links for ${email.name}:\n${email.linkUrl}`,
      `Reading this on another device? Type this code where you asked to sign in: ${email.code}`,
      `${email.lasts} If you didn't ask to sign in, you can ignore this email.`,
    ].join("\n\n"),
  }),
});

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
  await hotelSignIn.invite(db, mailer, { email, baseUrl: input.baseUrl }, now);
}

// Someone typed an email on the sign-in page. It answers nothing, so the page
// says the same whatever the address: nobody can find out which addresses
// belong to hotels. Past the hourly limit, nothing more is sent.
export const requestSignIn = hotelSignIn.requestSignIn;

// For the link's page: which hotel it signs in for, without using it up, so
// email scanners that open links can't spend it. Null when it's no good.
export async function peekSignInLink(db: Db, link: string, now = new Date()): Promise<{ hotelName: string } | null> {
  const hotel = await hotelSignIn.peekLink(db, link, now);
  return hotel && { hotelName: hotel.name };
}

export const signInWithLink = hotelSignIn.signInWithLink;
export const signInWithCode = hotelSignIn.signInWithCode;

// The hotel a device is signed in for, or null.
export async function signedInHotel(
  db: Db,
  token: string | undefined,
  now = new Date(),
): Promise<{ hotelId: string; email: string } | null> {
  const session = await hotelSignIn.signedIn(db, token, now);
  return session && { hotelId: session.id, email: session.email };
}

export const signOut = hotelSignIn.signOut;
