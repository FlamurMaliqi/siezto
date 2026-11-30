import { asc, eq } from "drizzle-orm";
import type { Db } from "@/db";
import { creatorEmails, creatorSessions, creatorSignInRequests, creators } from "@/db/schema";
import type { Mailer } from "./email";
import { InputError, isUuid } from "./errors";
import { normalizeEmail, signInFor } from "./sign-in";

// Creators sign in the same way hotels do (sign-in.ts): no password, an
// email with a link and a 6-digit code, then 30 days on that device. Only
// addresses the admin invited sign in.

const creatorSignIn = signInFor({
  requests: creatorSignInRequests,
  sessions: creatorSessions,
  path: "/creator",
  async account(db, email) {
    const [row] = await db
      .select({ id: creators.id, name: creators.name })
      .from(creatorEmails)
      .innerJoin(creators, eq(creators.id, creatorEmails.creatorId))
      .where(eq(creatorEmails.email, email));
    return row ?? null;
  },
  inviteEmail: (email) => ({
    to: email.to,
    subject: "Your Creator Links page",
    text: [
      `Hello ${email.name},`,
      "Your own Creator Links page is ready: your hotels, codes and links, how often they're clicked, and the bookings they bring.",
      `Open this link to sign in:\n${email.linkUrl}`,
      `Or go to ${email.codeUrl} and type this code: ${email.code}`,
      `${email.lasts} After that, ask for a new one at ${email.signInUrl}.`,
    ].join("\n\n"),
  }),
  signInEmail: (email) => ({
    to: email.to,
    subject: "Sign in to Creator Links",
    text: [
      `Hello ${email.name},`,
      `Open this link to sign in to Creator Links:\n${email.linkUrl}`,
      `Reading this on another device? Type this code where you asked to sign in: ${email.code}`,
      `${email.lasts} If you didn't ask to sign in, you can ignore this email.`,
    ].join("\n\n"),
  }),
});

export async function listCreatorEmails(db: Db, creatorId: string): Promise<string[]> {
  if (!isUuid(creatorId)) return [];
  const rows = await db
    .select({ email: creatorEmails.email })
    .from(creatorEmails)
    .where(eq(creatorEmails.creatorId, creatorId))
    .orderBy(asc(creatorEmails.createdAt));
  return rows.map((row) => row.email);
}

// Every creator's sign-in addresses, for the admin's list.
export async function listAllCreatorEmails(db: Db): Promise<Map<string, string[]>> {
  const rows = await db.select().from(creatorEmails).orderBy(asc(creatorEmails.createdAt));
  const byCreator = new Map<string, string[]>();
  for (const row of rows) byCreator.set(row.creatorId, [...(byCreator.get(row.creatorId) ?? []), row.email]);
  return byCreator;
}

// The admin lets an address sign in for a creator and sends it a sign-in
// email. Not limited per hour: only the admin can invite.
export async function inviteCreatorEmail(
  db: Db,
  mailer: Mailer,
  input: { creatorId: string; email: string; baseUrl: string },
  now = new Date(),
) {
  const email = normalizeEmail(input.email);
  if (!email) throw new InputError("Check the email address.");
  const [creator] = isUuid(input.creatorId)
    ? await db.select({ id: creators.id }).from(creators).where(eq(creators.id, input.creatorId))
    : [];
  if (!creator) throw new InputError("That creator doesn't exist.");
  await db.insert(creatorEmails).values({ email, creatorId: creator.id }).onConflictDoNothing();
  const [owner] = await db
    .select({ creatorId: creatorEmails.creatorId })
    .from(creatorEmails)
    .where(eq(creatorEmails.email, email));
  if (owner?.creatorId !== creator.id) throw new InputError("That email already signs in for another creator.");
  await creatorSignIn.invite(db, mailer, { email, baseUrl: input.baseUrl }, now);
}

export const requestCreatorSignIn = creatorSignIn.requestSignIn;
export const peekCreatorSignInLink = creatorSignIn.peekLink;
export const creatorSignInWithLink = creatorSignIn.signInWithLink;
export const creatorSignInWithCode = creatorSignIn.signInWithCode;

// The creator a device is signed in as, or null.
export async function signedInCreator(
  db: Db,
  token: string | undefined,
  now = new Date(),
): Promise<{ creatorId: string; email: string } | null> {
  const session = await creatorSignIn.signedIn(db, token, now);
  return session && { creatorId: session.id, email: session.email };
}

export const creatorSignOut = creatorSignIn.signOut;
