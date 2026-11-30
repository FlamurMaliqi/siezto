import { asc } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { creatorSessions, outboxEmails } from "@/db/schema";
import {
  creatorSignInWithCode,
  creatorSignInWithLink,
  inviteCreatorEmail,
  listCreatorEmails,
  peekCreatorSignInLink,
  requestCreatorSignIn,
  signedInCreator,
} from "./creator-sign-in";
import { createCreator } from "./creators";
import { outboxMailer } from "./email";
import { InputError } from "./errors";
import { inviteHotelEmail, signedInHotel, signInWithLink } from "./hotel-sign-in";
import { createHotel } from "./hotels";

// Creators sign in with the hotels' rules (sign-in.ts); these tests check
// that the creators' side is wired to them, and kept apart from the hotels'.

const baseUrl = "https://creator-links.test";
const minutes = (count: number) => count * 60_000;
let db: Db;
let saraId: string;
let miaId: string;

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  saraId = (await createCreator(db, { name: "Sara", handle: "sara", email: "sara@example.com" })).id;
  miaId = (await createCreator(db, { name: "Mia", handle: "mia", email: null })).id;
});

async function newestEmail(to: string) {
  const emails = (await db.select().from(outboxEmails).orderBy(asc(outboxEmails.createdAt))).filter(
    (email) => email.to === to,
  );
  const email = emails.at(-1);
  if (!email) throw new Error(`No email to ${to}`);
  const link = /\/creator\/sign-in\/link\/([A-Za-z0-9_-]+)/.exec(email.text)?.[1] ?? "";
  const code = /: (\d{6})\b/.exec(email.text)?.[1] ?? "";
  return { ...email, link, code, count: emails.length };
}

const invite = (email: string, now = new Date()) =>
  inviteCreatorEmail(db, outboxMailer(db), { creatorId: saraId, email, baseUrl }, now);
const ask = (email: string, now = new Date()) => requestCreatorSignIn(db, outboxMailer(db), { email, baseUrl }, now);

describe("creators signing in", () => {
  it("sends the invited creator a link and a code to their own pages", async () => {
    await invite(" Sara@Example.com ");
    const email = await newestEmail("sara@example.com");
    expect(email.subject).toBe("Your Creator Links page");
    expect(email.text).toContain(`${baseUrl}/creator/sign-in/link/${email.link}`);
    expect(email.text).toContain(`${baseUrl}/creator/sign-in/code`);
    expect(email.code).toMatch(/^\d{6}$/);
    expect(await listCreatorEmails(db, saraId)).toEqual(["sara@example.com"]);

    expect(await peekCreatorSignInLink(db, email.link)).toEqual({ id: saraId, name: "Sara" });
    const token = await creatorSignInWithLink(db, email.link);
    expect(await signedInCreator(db, token ?? "")).toEqual({ creatorId: saraId, email: "sara@example.com" });
    expect(await creatorSignInWithLink(db, email.link)).toBeNull();
  });

  it("signs in with the code, once, and stops after 5 wrong ones", async () => {
    await invite("sara@example.com");
    await ask("sara@example.com");
    const { code, subject } = await newestEmail("sara@example.com");
    expect(subject).toBe("Sign in to Creator Links");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) await creatorSignInWithCode(db, { email: "sara@example.com", code: wrong });
    const token = await creatorSignInWithCode(db, { email: "Sara@example.com", code });
    expect(await signedInCreator(db, token ?? "")).toMatchObject({ creatorId: saraId });
    expect(await creatorSignInWithCode(db, { email: "sara@example.com", code })).toBeNull();

    await ask("sara@example.com");
    const next = await newestEmail("sara@example.com");
    for (let i = 0; i < 5; i++) await creatorSignInWithCode(db, { email: "sara@example.com", code: wrong });
    expect(await creatorSignInWithCode(db, { email: "sara@example.com", code: next.code })).toBeNull();
  });

  it("has the hotels' time limits: 15 minutes for a link, 30 days on a device, 5 emails an hour", async () => {
    const start = new Date("2026-11-30T10:00:00Z");
    await invite("sara@example.com", start);
    const { link } = await newestEmail("sara@example.com");
    expect(await creatorSignInWithLink(db, link, new Date(start.getTime() + minutes(15) + 1))).toBeNull();

    for (let i = 1; i <= 6; i++) await ask("sara@example.com", new Date(start.getTime() + minutes(i)));
    expect((await newestEmail("sara@example.com")).count).toBe(5);

    const token = await creatorSignInWithLink(db, (await newestEmail("sara@example.com")).link, new Date(start.getTime() + minutes(5)));
    const day = 24 * 60 * minutes(1);
    expect(await signedInCreator(db, token ?? "", new Date(start.getTime() + 29 * day))).not.toBeNull();
    expect(await signedInCreator(db, token ?? "", new Date(start.getTime() + 30 * day + minutes(6)))).toBeNull();
    const [session] = await db.select().from(creatorSessions);
    expect(session.tokenHash).not.toBe(token);
  });

  it("sends nothing to an address that isn't a creator's, and won't give one email to two creators", async () => {
    await ask("stranger@example.com");
    expect(await db.select().from(outboxEmails)).toEqual([]);
    await invite("sara@example.com");
    await expect(
      inviteCreatorEmail(db, outboxMailer(db), { creatorId: miaId, email: "sara@example.com", baseUrl }),
    ).rejects.toThrow(InputError);
    await expect(invite("not an email")).rejects.toThrow("Check the email address.");
  });

  it("keeps creators and hotels apart: one's sign-in never opens the other's pages", async () => {
    const hotel = await createHotel(db, {
      name: "Hotel Alma",
      bookingSystem: "other",
      bookingPageUrl: "https://example.com/book",
      discountPercent: 10,
      commissionBps: 1000,
    });
    await inviteHotelEmail(db, outboxMailer(db), { hotelId: hotel.id, email: "sara@example.com", baseUrl });
    await invite("sara@example.com");
    const creatorEmail = await newestEmail("sara@example.com");
    const creatorToken = await creatorSignInWithLink(db, creatorEmail.link);
    expect(await signedInHotel(db, creatorToken ?? "")).toBeNull();
    // A creator's link isn't a hotel's.
    expect(await signInWithLink(db, creatorEmail.link)).toBeNull();
  });
});
