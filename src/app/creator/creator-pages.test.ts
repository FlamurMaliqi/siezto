import { asc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type Db, getDb } from "@/db";
import { instagramAccounts, instagramPosts, links, outboxEmails } from "@/db/schema";
import { createFakeInstagram, fakeInstagramApp, fakeMetaApp } from "@/dev/fake-instagram";
import { inviteCreatorEmail } from "@/server/creator-sign-in";
import { createCreator, type Creator, listCreatorLinks } from "@/server/creators";
import { outboxMailer } from "@/server/email";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel, followLink } from "@/server/links";
import { POST as setAssistant } from "./(signed-in)/instagram/assistant/route";
import { POST as connect } from "./(signed-in)/instagram/connect/route";
import { GET as connected } from "./(signed-in)/instagram/connected/route";
import { POST as disconnect } from "./(signed-in)/instagram/disconnect/route";
import { POST as savePostHotel } from "./(signed-in)/instagram/posts/route";
import { POST as saveTips } from "./(signed-in)/instagram/tips/route";
import { POST as send } from "./sign-in/send/route";
import { POST as verify } from "./sign-in/verify/route";
import { POST as signOut } from "./sign-out/route";

// The creator's own pages, through the routes their forms post to.

const baseUrl = "https://creator-links.test";
const instagramUrl = "https://instagram.test";
let db: Db;
let sara: Creator;
let mia: Creator;

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  process.env.PUBLIC_BASE_URL = baseUrl;
  process.env.INSTAGRAM_LOGIN = "instagram";
  process.env.INSTAGRAM_APP_ID = fakeInstagramApp.appId;
  process.env.INSTAGRAM_APP_SECRET = fakeInstagramApp.appSecret;
  for (const name of ["INSTAGRAM_LOGIN_URL", "INSTAGRAM_API_URL", "INSTAGRAM_GRAPH_URL"]) process.env[name] = instagramUrl;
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

describe("the Instagram page's forms", () => {
  const fake = createFakeInstagram({ appUrl: baseUrl, selfUrl: instagramUrl, deliver: async () => new Response("ok") });
  let saraCookie = "";
  let miaCookie = "";
  let almaId = "";

  // Signs in through the pages with the code, and answers the device's cookie.
  async function signIn(email: string) {
    await send(form("/creator/sign-in/send", { email }));
    const { code } = await newestEmail(email);
    const response = await verify(form("/creator/sign-in/verify", { email, code }));
    return `creator_session=${response.cookies.get("creator_session")?.value}`;
  }

  beforeAll(async () => {
    saraCookie = await signIn("sara@example.com");
    miaCookie = await signIn("mia@example.com");
    almaId = (await db.select({ hotelId: links.hotelId }).from(links).where(eq(links.slug, "sara-alma")))[0].hotelId;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function onPretendInstagram() {
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      const request = new Request(url, init);
      if (new URL(request.url).origin !== instagramUrl) throw new Error(`Not on the pretend Instagram: ${request.url}`);
      return fake.handle(request);
    });
  }

  it("connects Instagram for the signed-in creator only", async () => {
    onPretendInstagram();
    const started = await connect(form("/creator/instagram/connect", {}, { cookie: saraCookie }));
    const authorize = new URL(started.headers.get("location") ?? "");
    expect(`${authorize.origin}${authorize.pathname}`).toBe(`${instagramUrl}/oauth/authorize`);
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${baseUrl}/creator/instagram/connected`);
    const allowed = await fake.handle(
      new Request(`${instagramUrl}/oauth/authorize`, {
        method: "POST",
        body: new URLSearchParams({ choice: "allow", redirect_uri: authorize.searchParams.get("redirect_uri") ?? "", state: authorize.searchParams.get("state") ?? "" }),
      }),
    );
    const back = new URL(allowed.headers.get("location") ?? "");

    // Mia can't finish Sara's sign-in with Instagram.
    const stolen = await connected(new NextRequest(back, { headers: { cookie: miaCookie } }));
    expect(stolen.headers.get("location")).toMatch(/^\/creator\/instagram\?error=This%20sign-in%20with%20Instagram%20is%20too%20old/);

    // The state was used up by that try, so Sara starts again.
    const again = new URL((await connect(form("/creator/instagram/connect", {}, { cookie: saraCookie }))).headers.get("location") ?? "");
    const allowedAgain = await fake.handle(
      new Request(`${instagramUrl}/oauth/authorize`, {
        method: "POST",
        body: new URLSearchParams({ choice: "allow", redirect_uri: again.searchParams.get("redirect_uri") ?? "", state: again.searchParams.get("state") ?? "" }),
      }),
    );
    const done = await connected(new NextRequest(new URL(allowedAgain.headers.get("location") ?? ""), { headers: { cookie: saraCookie } }));
    expect(done.headers.get("location")).toBe("/creator/instagram?saved=1");
    const accounts = await db.select().from(instagramAccounts);
    expect(accounts.map((account) => [account.creatorId, account.username])).toEqual([[sara.id, "sara.travels"]]);
    expect(await db.select().from(instagramPosts).where(eq(instagramPosts.creatorId, sara.id))).toHaveLength(4);
  });

  it("says so when the creator cancelled on Instagram", async () => {
    const cancelled = await connected(
      new NextRequest(`${baseUrl}/creator/instagram/connected?error=access_denied&error_reason=user_denied`, { headers: { cookie: miaCookie } }),
    );
    expect(cancelled.headers.get("location")).toMatch(/error=Instagram%20wasn't%20connected/);
  });

  it("turns only the signed-in creator's assistant on, and only once Instagram is connected", async () => {
    const mias = await setAssistant(form("/creator/instagram/assistant", { on: "on", creatorId: sara.id }, { cookie: miaCookie }));
    expect(mias.headers.get("location")).toMatch(/error=Connect%20Instagram%20first/);
    await setAssistant(form("/creator/instagram/assistant", { on: "on" }, { cookie: saraCookie }));
    expect((await db.select().from(instagramAccounts))[0].assistantOn).toBe(true);
    await setAssistant(form("/creator/instagram/assistant", { on: "" }, { cookie: saraCookie }));
    expect((await db.select().from(instagramAccounts))[0].assistantOn).toBe(false);
  });

  it("fixes the hotel of the creator's own posts only, and tips only for their own hotels", async () => {
    const saved = await savePostHotel(form("/creator/instagram/posts", { postId: "18000000000000004", hotelId: almaId }, { cookie: saraCookie }));
    expect(saved.headers.get("location")).toBe("/creator/instagram?saved=1");
    const [post] = await db.select().from(instagramPosts).where(eq(instagramPosts.id, "18000000000000004"));
    expect(post).toMatchObject({ hotelId: almaId, hotelSetBy: "creator" });

    // Mia has no such post, and Alma isn't her hotel.
    const notHers = await savePostHotel(form("/creator/instagram/posts", { postId: "18000000000000004", hotelId: "" }, { cookie: miaCookie }));
    expect(notHers.headers.get("location")).toMatch(/error=That%20isn't%20one%20of%20your%20posts/);
    expect((await db.select().from(instagramPosts).where(eq(instagramPosts.id, "18000000000000004")))[0].hotelId).toBe(almaId);

    await saveTips(form("/creator/instagram/tips", { hotelId: almaId, tips: "Ask for the sea view." }, { cookie: saraCookie }));
    expect((await db.select().from(links).where(eq(links.slug, "sara-alma")))[0].tips).toBe("Ask for the sea view.");
    const miasTips = await saveTips(form("/creator/instagram/tips", { hotelId: almaId, tips: "Mine now" }, { cookie: miaCookie }));
    expect(miasTips.headers.get("location")).toBe("/creator/instagram?saved=1");
    // Mia has her own link at Alma, so that's her own tip; Sara's stays.
    expect((await db.select().from(links).where(eq(links.slug, "sara-alma")))[0].tips).toBe("Ask for the sea view.");
    expect((await db.select().from(links).where(eq(links.slug, "mia-alma")))[0].tips).toBe("Mine now");
  });

  it("connects with Unified Login too, through Meta's dialog, and disconnecting stops the webhooks", async () => {
    const unified = {
      INSTAGRAM_LOGIN: "unified",
      META_APP_ID: fakeMetaApp.appId,
      META_APP_SECRET: fakeMetaApp.appSecret,
      META_LOGIN_CONFIG_ID: fakeMetaApp.configId,
      FACEBOOK_LOGIN_URL: instagramUrl,
      FACEBOOK_GRAPH_URL: instagramUrl,
    };
    const before = Object.fromEntries(Object.keys(unified).map((name) => [name, process.env[name]]));
    Object.assign(process.env, unified);
    try {
      onPretendInstagram();
      // Sara was connected with Instagram Login: she disconnects, then connects the new way.
      await disconnect(form("/creator/instagram/disconnect", {}, { cookie: saraCookie }));
      const started = await connect(form("/creator/instagram/connect", {}, { cookie: saraCookie }));
      const dialog = new URL(started.headers.get("location") ?? "");
      expect(`${dialog.origin}${dialog.pathname}`).toBe(`${instagramUrl}/dialog/oauth`);
      expect(dialog.searchParams.get("config_id")).toBe(fakeMetaApp.configId);
      const page = await (await fake.handle(new Request(dialog))).text();
      expect(page).toContain("Business portfolio");
      expect(page).toContain("Instagram accounts to share");

      const choose = (accounts: string[]) =>
        fake.handle(
          new Request(`${instagramUrl}/dialog/oauth`, {
            method: "POST",
            body: new URLSearchParams([
              ["choice", "allow"],
              ["redirect_uri", dialog.searchParams.get("redirect_uri") ?? ""],
              ["state", dialog.searchParams.get("state") ?? ""],
              ...accounts.map((id) => ["account", id]),
            ]),
          }),
        );
      // Sharing both of the portfolio's accounts isn't taken: the assistant answers for one.
      const both = await choose([fake.account.instagramId, fake.otherAccount.id]);
      const refused = await connected(new NextRequest(new URL(both.headers.get("location") ?? ""), { headers: { cookie: saraCookie } }));
      expect(refused.headers.get("location")).toMatch(/error=You%20shared%202%20Instagram%20accounts/);

      const again = new URL((await connect(form("/creator/instagram/connect", {}, { cookie: saraCookie }))).headers.get("location") ?? "");
      dialog.searchParams.set("state", again.searchParams.get("state") ?? "");
      const one = await choose([fake.account.instagramId]);
      const done = await connected(new NextRequest(new URL(one.headers.get("location") ?? ""), { headers: { cookie: saraCookie } }));
      expect(done.headers.get("location")).toBe("/creator/instagram?saved=1");
      const [account] = await db.select().from(instagramAccounts).where(eq(instagramAccounts.creatorId, sara.id));
      expect(account).toMatchObject({ instagramId: fake.account.instagramId, appUserId: fake.account.systemUserId, tokenExpiresAt: null });
      expect(fake.state.subscribedFields).toEqual(["messages", "comments"]);

      await disconnect(form("/creator/instagram/disconnect", {}, { cookie: saraCookie }));
      expect(fake.state.subscribedFields).toEqual([]);
      expect((await db.select().from(instagramAccounts).where(eq(instagramAccounts.creatorId, sara.id)))[0].token).toBeNull();
    } finally {
      for (const [name, value] of Object.entries(before)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  });

  it("sends a device that isn't signed in to the sign-in page, and refuses other websites' forms", async () => {
    for (const cookie of ["", "creator_session=made-up"]) {
      const response = await setAssistant(form("/creator/instagram/assistant", { on: "on" }, { cookie }));
      expect(response.headers.get("location")).toBe("/creator/sign-in");
    }
    const crossSite = await saveTips(
      form("/creator/instagram/tips", { hotelId: almaId, tips: "x" }, { cookie: saraCookie, "sec-fetch-site": "cross-site" }),
    );
    expect(crossSite.status).toBe(403);
  });
});
