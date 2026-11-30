import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { and, count, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import type { SessionsTable, SignInRequestsTable } from "@/db/schema";
import type { Email, Mailer } from "./email";
import { keyedHash } from "./secrets";

// How hotels and creators sign in (decided 2026-11-20 for hotels, and the
// same for creators): no password. They type their email, and if the address
// belongs to someone, it gets one email with a link and a 6-digit code. The
// link signs in on the device it's opened on; the code is for reading the
// email on one device and signing in on another. Either works once, for a
// short while, and a newer email replaces the one before. The device then
// stays signed in for 30 days. Only the admin adds addresses, by inviting
// them: there's no public sign-up yet. Each kind of account has its own
// tables and emails; hotel-sign-in.ts and creator-sign-in.ts set them up.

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

// What's in a sign-in email, for the kind of account to word it.
export type SignInEmail = {
  to: string;
  // The hotel's or creator's name.
  name: string;
  linkUrl: string;
  // Where to type the code, and where to ask for a new email.
  codeUrl: string;
  signInUrl: string;
  code: string;
  // "The link and the code work once, for 15 minutes."
  lasts: string;
};

export type SignInKind = {
  requests: SignInRequestsTable;
  sessions: SessionsTable;
  // The pages' address, like /hotel.
  path: string;
  // Who an address signs in for, or null when it signs in for nobody.
  account(db: Db, email: string): Promise<{ id: string; name: string } | null>;
  inviteEmail(email: SignInEmail): Email;
  signInEmail(email: SignInEmail): Email;
};

export function signInFor(kind: SignInKind) {
  const { requests, sessions } = kind;

  // Not used yet, and not older than the time a link and code last.
  const live = (now: Date) =>
    and(isNull(requests.usedAt), gt(requests.createdAt, new Date(now.getTime() - signInRules.validMinutes * minute)));

  async function sendSignInEmail(
    db: Db,
    mailer: Mailer,
    input: { email: string; name: string; baseUrl: string; invite: boolean },
    now: Date,
  ) {
    const id = randomUUID();
    const link = randomBytes(32).toString("base64url");
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await db.transaction(async (tx) => {
      // Emails older than the hourly limit aren't needed anymore.
      await tx.delete(requests).where(lt(requests.createdAt, new Date(now.getTime() - day)));
      // A newer email replaces the ones before it.
      await tx
        .update(requests)
        .set({ usedAt: now })
        .where(and(eq(requests.email, input.email), isNull(requests.usedAt)));
      await tx
        .insert(requests)
        .values({ id, email: input.email, linkHash: hashToken(link), codeHash: hashCode(id, code), createdAt: now });
    });

    const base = `${input.baseUrl.replace(/\/+$/, "")}${kind.path}`;
    const email: SignInEmail = {
      to: input.email,
      name: input.name,
      linkUrl: `${base}/sign-in/link/${link}`,
      codeUrl: `${base}/sign-in/code`,
      signInUrl: `${base}/sign-in`,
      code,
      lasts: `The link and the code work once, for ${signInRules.validMinutes} minutes.`,
    };
    await mailer.send(input.invite ? kind.inviteEmail(email) : kind.signInEmail(email));
  }

  async function startSession(db: Db, email: string, now: Date): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    await db.delete(sessions).where(lt(sessions.expiresAt, now));
    await db.insert(sessions).values({
      tokenHash: hashToken(token),
      email,
      createdAt: now,
      expiresAt: new Date(now.getTime() + signInRules.sessionDays * day),
    });
    return token;
  }

  return {
    // The admin invited an address that signs in already; sends it a sign-in
    // email. Not limited per hour: only the admin can invite.
    async invite(db: Db, mailer: Mailer, input: { email: string; baseUrl: string }, now = new Date()) {
      const account = await kind.account(db, input.email);
      if (!account) throw new Error(`${input.email} signs in for nobody.`);
      await sendSignInEmail(db, mailer, { email: input.email, name: account.name, baseUrl: input.baseUrl, invite: true }, now);
    },

    // Someone typed an email on the sign-in page. It answers nothing, so the
    // page says the same whatever the address: nobody can find out which
    // addresses sign in. Past the hourly limit, nothing more is sent.
    async requestSignIn(db: Db, mailer: Mailer, input: { email: string; baseUrl: string }, now = new Date()) {
      const email = normalizeEmail(input.email);
      if (!email) return;
      const account = await kind.account(db, email);
      if (!account) return;
      const [{ sent }] = await db
        .select({ sent: count() })
        .from(requests)
        .where(and(eq(requests.email, email), gt(requests.createdAt, new Date(now.getTime() - 60 * minute))));
      if (sent >= signInRules.emailsPerHour) return;
      await sendSignInEmail(db, mailer, { email, name: account.name, baseUrl: input.baseUrl, invite: false }, now);
    },

    // For the link's page: who it signs in, without using it up, so email
    // scanners that open links can't spend it. Null when it's no good.
    async peekLink(db: Db, link: string, now = new Date()): Promise<{ id: string; name: string } | null> {
      const [row] = await db
        .select({ email: requests.email })
        .from(requests)
        .where(and(eq(requests.linkHash, hashToken(link)), live(now)));
      return row ? kind.account(db, row.email) : null;
    },

    // Answers the new session's token, or null when the link is no good.
    async signInWithLink(db: Db, link: string, now = new Date()): Promise<string | null> {
      const [used] = await db
        .update(requests)
        .set({ usedAt: now })
        .where(and(eq(requests.linkHash, hashToken(link)), live(now)))
        .returning({ email: requests.email });
      return used ? startSession(db, used.email, now) : null;
    },

    // Answers the new session's token, or null when the code is wrong, used,
    // too old, or tried too often. The answer doesn't say which.
    async signInWithCode(db: Db, input: { email: string; code: string }, now = new Date()): Promise<string | null> {
      const email = normalizeEmail(input.email);
      const code = input.code.replace(/\s/g, "");
      if (!email || !/^\d{6}$/.test(code)) return null;
      // Counts the try before checking it, so tries sent at once can't pass the limit.
      const tried = await db
        .update(requests)
        .set({ codeTries: sql`${requests.codeTries} + 1` })
        .where(and(eq(requests.email, email), live(now), lt(requests.codeTries, signInRules.maxCodeTries)))
        .returning({ id: requests.id, codeHash: requests.codeHash });
      const request = tried.find((row) => sameHash(row.codeHash, hashCode(row.id, code)));
      if (!request) return null;
      const [used] = await db
        .update(requests)
        .set({ usedAt: now })
        .where(and(eq(requests.id, request.id), isNull(requests.usedAt)))
        .returning({ id: requests.id });
      return used ? startSession(db, email, now) : null;
    },

    // Who a device is signed in as, or null.
    async signedIn(
      db: Db,
      token: string | undefined,
      now = new Date(),
    ): Promise<{ id: string; name: string; email: string } | null> {
      if (!token) return null;
      const [session] = await db
        .select({ email: sessions.email })
        .from(sessions)
        .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, now)));
      const account = session && (await kind.account(db, session.email));
      return account ? { ...account, email: session.email } : null;
    },

    async signOut(db: Db, token: string | undefined) {
      if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    },
  };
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
