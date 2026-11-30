import { asc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { type Db, getDb } from "@/db";
import { outboxEmails } from "@/db/schema";
import { inviteCreatorEmail } from "@/server/creator-sign-in";
import { createCreator, type Creator, listCreatorLinks } from "@/server/creators";
import { outboxMailer } from "@/server/email";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel, followLink } from "@/server/links";
import { POST as send } from "./sign-in/send/route";
import { POST as verify } from "./sign-in/verify/route";
import { POST as signOut } from "./sign-out/route";

// The creator's own pages, through the routes their forms post to.

const baseUrl = "https://creator-links.test";
let db: Db;
let sara: Creator;
let mia: Creator;

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  process.env.PUBLIC_BASE_URL = baseUrl;
  db = await getDb();
  sara = await createCreator(db, { name: "Sara", handle: "sara", email: "sara@example.com" });
  mia = await createCreator(db, { name: "Mia", handle: "mia", email: "mia@example.com" });
  await inviteCreatorEmail(db, outboxMailer(db), { creatorId: sara.id, email: "sara@example.com", baseUrl });
  await inviteCreatorEmail(db, outboxMailer(db), { creatorId: mia.id, email: "mia@example.com", baseUrl });
});

function form(path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost${path}`, { method: "POST", body: new URLSearchParams(fields), headers });
}

async function newestEmail(to: string) {
  const emails = await db.select().from(outboxEmails).where(eq(outboxEmails.to, to)).orderBy(asc(outboxEmails.createdAt));
  const text = emails.at(-1)?.text ?? "";
  return {
    link: /\/creator\/sign-in\/link\/([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? "",
    code: /: (\d{6})\b/.exec(text)?.[1] ?? "",
  };
}

describe("signing in", () => {
  it("signs in with the invite's link, and keeps the device signed in with a private cookie for /creator", async () => {
    const { link } = await newestEmail("sara@example.com");
    const response = await verify(form("/creator/sign-in/verify", { link }));
    expect(response.headers.get("location")).toBe("/creator");
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/creator_session=[A-Za-z0-9_-]{43}/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Path=\/creator/);
    expect(cookie).toMatch(/Max-Age=2592000/);

    const again = await verify(form("/creator/sign-in/verify", { link }));
    expect(again.headers.get("location")).toBe(`/creator/sign-in/link/${link}`);
  });

  it("signs in with the code, says the same for any email, and signs out", async () => {
    const known = await send(form("/creator/sign-in/send", { email: "Mia@Example.com" }));
    const unknown = await send(form("/creator/sign-in/send", { email: "someone@else.example" }));
    for (const response of [known, unknown]) expect(response.headers.get("location")).toBe("/creator/sign-in/code");
    expect(known.cookies.get("creator_sign_in")?.value).toBe("mia@example.com");

    const { code } = await newestEmail("mia@example.com");
    const wrong = await verify(form("/creator/sign-in/verify", { email: "mia@example.com", code: code === "000000" ? "111111" : "000000" }));
    expect(wrong.headers.get("location")).toMatch(/^\/creator\/sign-in\/code\?error=That%20code%20didn't%20work/);
    const signedIn = await verify(form("/creator/sign-in/verify", { email: "mia@example.com", code }));
    const token = signedIn.cookies.get("creator_session")?.value ?? "";
    expect(token).toHaveLength(43);

    const out = await signOut(form("/creator/sign-out", {}, { cookie: `creator_session=${token}` }));
    expect(out.headers.get("location")).toBe("/creator/sign-in");
    expect(out.cookies.get("creator_session")?.value).toBe("");
  });

  it("refuses a form sent from another website", async () => {
    const crossSite = await send(
      form("/creator/sign-in/send", { email: "sara@example.com" }, { "sec-fetch-site": "cross-site" }),
    );
    expect(crossSite.status).toBe(403);
    const fromEvil = await signOut(form("/creator/sign-out", {}, { origin: "https://evil.example", host: "localhost" }));
    expect(fromEvil.status).toBe(403);
  });
});

describe("the home page", () => {
  it("shows the creator's own hotels, codes, links, clicks and bookings", async () => {
    const hotel = await createHotel(db, {
      name: "Hotel Alma",
      bookingSystem: "other",
      bookingPageUrl: "https://alma.example/book?code={code}",
      discountPercent: 10,
      commissionBps: 1000,
      perk: "A welcome drink",
    });
    await addCreatorToHotel(db, { hotelId: hotel.id, creatorId: sara.id, slug: "sara-alma", code: "SARA10" });
    await addCreatorToHotel(db, { hotelId: hotel.id, creatorId: mia.id, slug: "mia-alma", code: "MIA10" });
    await followLink(db, "sara-alma");
    await followLink(db, "sara-alma");

    expect(await listCreatorLinks(db, sara.id)).toEqual([
      expect.objectContaining({ hotelName: "Hotel Alma", slug: "sara-alma", code: "SARA10", clicks: 2, bookingCount: 0 }),
    ]);
    expect(await listCreatorLinks(db, mia.id)).toEqual([expect.objectContaining({ slug: "mia-alma", clicks: 0 })]);
  });
});
