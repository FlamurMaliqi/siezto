import { asc } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { hotelSessions, outboxEmails, signInRequests } from "@/db/schema";
import { outboxMailer } from "./email";
import { InputError } from "./errors";
import {
  inviteHotelEmail,
  listHotelEmails,
  peekSignInLink,
  requestSignIn,
  signedInHotel,
  signInWithCode,
  signInWithLink,
} from "./hotel-sign-in";
import { createHotel } from "./hotels";

const baseUrl = "https://creator-links.test";
const minutes = (count: number) => count * 60_000;
let db: Db;
let alpinaId: string;
let seasideId: string;

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  const hotel = (name: string) =>
    createHotel(db, {
      name,
      bookingSystem: "other",
      bookingPageUrl: "https://example.com/book",
      discountPercent: 10,
      commissionBps: 1000,
    });
  alpinaId = (await hotel("Hotel Alpina")).id;
  seasideId = (await hotel("Seaside Inn")).id;
});

// The link and the code in the newest email to this address.
async function newestEmail(to: string) {
  const emails = (await db.select().from(outboxEmails).orderBy(asc(outboxEmails.createdAt))).filter(
    (email) => email.to === to,
  );
  const email = emails.at(-1);
  if (!email) throw new Error(`No email to ${to}`);
  const link = /\/hotel\/sign-in\/link\/([A-Za-z0-9_-]+)/.exec(email.text)?.[1] ?? "";
  const code = /: (\d{6})\b/.exec(email.text)?.[1] ?? "";
  return { ...email, link, code, count: emails.length };
}

const invite = (email: string, now = new Date()) =>
  inviteHotelEmail(db, outboxMailer(db), { hotelId: alpinaId, email, baseUrl }, now);
const ask = (email: string, now = new Date()) => requestSignIn(db, outboxMailer(db), { email, baseUrl }, now);

describe("inviting", () => {
  it("sends the invited hotel one email with a link and a 6-digit code", async () => {
    await invite(" Reservations@Hotel-Alpina.ch ");

    const email = await newestEmail("reservations@hotel-alpina.ch");
    expect(email.subject).toBe("Set up Creator Links for Hotel Alpina");
    expect(email.text).toContain(`${baseUrl}/hotel/sign-in/link/${email.link}`);
    expect(email.link).toHaveLength(43);
    expect(email.code).toMatch(/^\d{6}$/);
    expect(await listHotelEmails(db, alpinaId)).toEqual(["reservations@hotel-alpina.ch"]);
  });

  it("keeps only hashes of the link and the code", async () => {
    await invite("reservations@hotel-alpina.ch");
    const { link, code } = await newestEmail("reservations@hotel-alpina.ch");
    const [request] = await db.select().from(signInRequests);
    expect(JSON.stringify(request)).not.toContain(link);
    expect(JSON.stringify(request)).not.toContain(code);
  });

  it("won't give one email to two hotels", async () => {
    await invite("owner@example.com");
    await expect(
      inviteHotelEmail(db, outboxMailer(db), { hotelId: seasideId, email: "owner@example.com", baseUrl }),
    ).rejects.toThrow(InputError);
    await expect(invite("not an email")).rejects.toThrow("Check the email address.");
  });
});

describe("signing in", () => {
  it("signs in with the link from the invite, once", async () => {
    await invite("reservations@hotel-alpina.ch");
    const { link } = await newestEmail("reservations@hotel-alpina.ch");

    // Opening the link's page doesn't use it up.
    expect(await peekSignInLink(db, link)).toEqual({ hotelName: "Hotel Alpina" });
    const token = await signInWithLink(db, link);
    expect(await signedInHotel(db, token ?? "")).toEqual({ hotelId: alpinaId, email: "reservations@hotel-alpina.ch" });

    expect(await signInWithLink(db, link)).toBeNull();
    expect(await peekSignInLink(db, link)).toBeNull();
  });

  it("signs in with the code on another device, once", async () => {
    await invite("reservations@hotel-alpina.ch");
    await ask("reservations@hotel-alpina.ch");
    const { code, subject } = await newestEmail("reservations@hotel-alpina.ch");
    expect(subject).toBe("Sign in to Creator Links");

    const token = await signInWithCode(db, { email: "Reservations@hotel-alpina.ch", code });
    expect(await signedInHotel(db, token ?? "")).toMatchObject({ hotelId: alpinaId });
    expect(await signInWithCode(db, { email: "reservations@hotel-alpina.ch", code })).toBeNull();
  });

  it("refuses a link or code after 15 minutes", async () => {
    const sentAt = new Date("2026-11-21T10:00:00Z");
    await invite("reservations@hotel-alpina.ch", sentAt);
    const { link, code } = await newestEmail("reservations@hotel-alpina.ch");
    const late = new Date(sentAt.getTime() + minutes(15) + 1);

    expect(await signInWithCode(db, { email: "reservations@hotel-alpina.ch", code }, late)).toBeNull();
    expect(await signInWithLink(db, link, late)).toBeNull();
    const inTime = new Date(sentAt.getTime() + minutes(14));
    expect(await signInWithLink(db, link, inTime)).not.toBeNull();
  });

  it("stops taking codes after 5 wrong ones, even the right one", async () => {
    await invite("reservations@hotel-alpina.ch");
    const { code } = await newestEmail("reservations@hotel-alpina.ch");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      expect(await signInWithCode(db, { email: "reservations@hotel-alpina.ch", code: wrong })).toBeNull();
    }
    expect(await signInWithCode(db, { email: "reservations@hotel-alpina.ch", code })).toBeNull();
  });

  it("takes the right code after a few wrong ones", async () => {
    await invite("reservations@hotel-alpina.ch");
    const { code } = await newestEmail("reservations@hotel-alpina.ch");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 4; i++) await signInWithCode(db, { email: "reservations@hotel-alpina.ch", code: wrong });
    expect(await signInWithCode(db, { email: "reservations@hotel-alpina.ch", code: ` ${code} ` })).not.toBeNull();
  });

  it("lets only the newest email sign in", async () => {
    await invite("reservations@hotel-alpina.ch");
    const first = await newestEmail("reservations@hotel-alpina.ch");
    await ask("reservations@hotel-alpina.ch");
    expect(await signInWithLink(db, first.link)).toBeNull();
    expect(await signInWithLink(db, (await newestEmail("reservations@hotel-alpina.ch")).link)).not.toBeNull();
  });

  it("keeps the device signed in for 30 days", async () => {
    const start = new Date("2026-11-21T10:00:00Z");
    await invite("reservations@hotel-alpina.ch", start);
    const token = await signInWithLink(db, (await newestEmail("reservations@hotel-alpina.ch")).link, start);
    const day = 24 * 60 * minutes(1);
    expect(await signedInHotel(db, token ?? "", new Date(start.getTime() + 29 * day))).not.toBeNull();
    expect(await signedInHotel(db, token ?? "", new Date(start.getTime() + 30 * day + 1))).toBeNull();
    expect(await signedInHotel(db, "made-up-token")).toBeNull();
    // Only the token's hash is kept.
    const [session] = await db.select().from(hotelSessions);
    expect(session.tokenHash).not.toBe(token);
  });
});

describe("asking for an email", () => {
  it("sends nothing to an address that isn't a hotel's, and says nothing about it", async () => {
    await expect(ask("stranger@example.com")).resolves.toBeUndefined();
    expect(await db.select().from(outboxEmails)).toEqual([]);
  });

  it("sends at most 5 emails an hour to one address", async () => {
    const start = new Date("2026-11-21T10:00:00Z");
    await invite("reservations@hotel-alpina.ch", start);
    for (let i = 1; i <= 6; i++) await ask("reservations@hotel-alpina.ch", new Date(start.getTime() + minutes(i)));
    // The invite and 4 more; the rest waited for the hour to pass.
    expect((await newestEmail("reservations@hotel-alpina.ch")).count).toBe(5);

    await ask("reservations@hotel-alpina.ch", new Date(start.getTime() + minutes(61)));
    expect((await newestEmail("reservations@hotel-alpina.ch")).count).toBe(6);
  });
});
