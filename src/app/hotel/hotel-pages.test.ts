import { asc, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type Db, getDb } from "@/db";
import { connectRequests, hotels, outboxEmails } from "@/db/schema";
import { createFakeLodgify, fakeLodgifyKey } from "@/dev/fake-lodgify";
import { pretendWebsites, webPage } from "@/dev/pretend-hotel-websites";
import { findBookingSystem } from "@/lib/booking-system-finder/find";
import { mailboxFromEnv } from "@/lib/email-copies";
import { getConnection } from "@/server/connections";
import { createCreator } from "@/server/creators";
import { outboxMailer } from "@/server/email";
import { takeInEmail } from "@/server/email-copies";
import { bookingsStep } from "@/server/hotel-setup";
import { inviteHotelEmail } from "@/server/hotel-sign-in";
import { createHotel, getHotel, type Hotel } from "@/server/hotels";
import { addCreatorToHotel, followLink } from "@/server/links";
import { fakeFactReader } from "@/dev/fake-fact-reader";
import type { WebsiteFactsReader } from "@/lib/hotel-facts";
import { addFact, getFactSheet, getFactSheetPage } from "@/server/hotel-facts";
import { POST as connectBookingSystem } from "./(setup)/bookings/connect/route";
import { POST as saveCheck } from "./(setup)/check/save/route";
import { POST as readFacts } from "./(setup)/facts/read/route";
import { POST as saveFacts } from "./(setup)/facts/save/route";
import { POST as saveWebsite } from "./(setup)/website/save/route";
import { GET as approvalReturn } from "./connect/[system]/route";
import { POST as send } from "./sign-in/send/route";
import { POST as verify } from "./sign-in/verify/route";

// The hotel's own pages, through the routes their forms post to: signing in,
// staying inside its own hotel, setting up one email-copy system and
// Lodgify, and fixing the fact sheet. The pages themselves only show what
// these save.

// Work for after the response waits here instead, and the AI that reads
// websites is a pretend one, or none.
const background = vi.hoisted(() => ({ tasks: [] as (() => unknown)[], reader: null as WebsiteFactsReader | null }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    background.tasks.push(task);
  },
}));
vi.mock("@/lib/hotel-facts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hotel-facts")>()),
  factReaderFromEnv: () => background.reader,
}));

const baseUrl = "https://creator-links.test";
let db: Db;
let alpina: Hotel;
let seaside: Hotel;

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  process.env.PUBLIC_BASE_URL = baseUrl;
  process.env.POSTMARK_INBOUND_ADDRESS = "1a2b3c@inbound.postmarkapp.com";
  process.env.LODGIFY_API_URL = "https://api.lodgify.test";
  // Only so the Vayada connector exists; nothing here reaches Vayada.
  for (const name of ["VAYADA_API_URL", "VAYADA_ADMIN_URL"]) process.env[name] = "https://vayada.test";
  for (const name of ["VAYADA_CLIENT_ID", "VAYADA_CLIENT_SECRET", "VAYADA_WEBHOOK_SECRET"]) process.env[name] = "test";
  db = await getDb();
  const hotel = (name: string) =>
    createHotel(db, {
      name,
      bookingSystem: "other",
      bookingPageUrl: "https://example.com/book",
      discountPercent: 10,
      commissionBps: 1000,
    });
  alpina = await hotel("Hotel Alpina");
  seaside = await hotel("Seaside Cottage");
  await inviteHotelEmail(db, outboxMailer(db), { hotelId: alpina.id, email: "front@hotel-alpina.ch", baseUrl });
  await inviteHotelEmail(db, outboxMailer(db), { hotelId: seaside.id, email: "owner@seaside.example", baseUrl });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function form(path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost${path}`, { method: "POST", body: new URLSearchParams(fields), headers });
}

async function newestEmail(to: string) {
  const emails = await db.select().from(outboxEmails).where(eq(outboxEmails.to, to)).orderBy(asc(outboxEmails.createdAt));
  const text = emails.at(-1)?.text ?? "";
  return {
    link: /\/hotel\/sign-in\/link\/([A-Za-z0-9_-]+)/.exec(text)?.[1] ?? "",
    code: /: (\d{6})\b/.exec(text)?.[1] ?? "",
  };
}

// Signs in through the pages with the code, and answers the device's
// cookie. Once per hotel, as one address gets only so many emails an hour.
const signedIn = new Map<string, string>();
async function signIn(email: string): Promise<string> {
  const known = signedIn.get(email);
  if (known) return known;
  await send(form("/hotel/sign-in/send", { email }));
  const { code } = await newestEmail(email);
  const response = await verify(form("/hotel/sign-in/verify", { email, code }));
  const cookie = `hotel_session=${response.cookies.get("hotel_session")?.value}`;
  signedIn.set(email, cookie);
  return cookie;
}

const reload = async (hotel: Hotel) => (await getHotel(db, hotel.id)) as Hotel;

describe("signing in", () => {
  it("signs in with the invite's link, and keeps the device signed in with a private cookie", async () => {
    await inviteHotelEmail(db, outboxMailer(db), { hotelId: alpina.id, email: "front@hotel-alpina.ch", baseUrl });
    const { link } = await newestEmail("front@hotel-alpina.ch");

    const response = await verify(form("/hotel/sign-in/verify", { link }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/hotel");
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/hotel_session=[A-Za-z0-9_-]{43}/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Path=\/hotel/);
    expect(cookie).toMatch(/Max-Age=2592000/);

    // Used once: the second time it goes back to the link's page, which says it's used.
    const again = await verify(form("/hotel/sign-in/verify", { link }));
    expect(again.headers.get("location")).toBe(`/hotel/sign-in/link/${link}`);
    expect(again.cookies.get("hotel_session")).toBeUndefined();
  });

  it("signs in with the code, and says the same for any email", async () => {
    const known = await send(form("/hotel/sign-in/send", { email: "Front@Hotel-Alpina.ch" }));
    const unknown = await send(form("/hotel/sign-in/send", { email: "someone@else.example" }));
    for (const response of [known, unknown]) {
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe("/hotel/sign-in/code");
    }
    expect(known.cookies.get("hotel_sign_in")?.value).toBe("front@hotel-alpina.ch");
    expect(await db.select().from(outboxEmails).where(eq(outboxEmails.to, "someone@else.example"))).toEqual([]);

    const { code } = await newestEmail("front@hotel-alpina.ch");
    const signedIn = await verify(form("/hotel/sign-in/verify", { email: "front@hotel-alpina.ch", code }));
    expect(signedIn.headers.get("location")).toBe("/hotel");
    expect(signedIn.cookies.get("hotel_session")?.value).toHaveLength(43);
  });

  it("refuses a wrong or reused code, with one message for both", async () => {
    await send(form("/hotel/sign-in/send", { email: "front@hotel-alpina.ch" }));
    const { code } = await newestEmail("front@hotel-alpina.ch");
    const wrong = code === "000000" ? "111111" : "000000";

    const refused = await verify(form("/hotel/sign-in/verify", { email: "front@hotel-alpina.ch", code: wrong }));
    expect(refused.headers.get("location")).toMatch(/^\/hotel\/sign-in\/code\?error=That%20code%20didn't%20work/);
    expect(refused.cookies.get("hotel_session")).toBeUndefined();

    await verify(form("/hotel/sign-in/verify", { email: "front@hotel-alpina.ch", code }));
    const reused = await verify(form("/hotel/sign-in/verify", { email: "front@hotel-alpina.ch", code }));
    expect(reused.headers.get("location")).toBe(refused.headers.get("location"));
  });

  it("refuses a form sent from another website, and takes its own pages' forms", async () => {
    const fromEvil = await send(
      form("/hotel/sign-in/send", { email: "front@hotel-alpina.ch" }, { origin: "https://evil.example", host: "localhost" }),
    );
    expect(fromEvil.status).toBe(403);
    const crossSite = await send(
      form("/hotel/sign-in/send", { email: "front@hotel-alpina.ch" }, { "sec-fetch-site": "cross-site", origin: "null" }),
    );
    expect(crossSite.status).toBe(403);
    // The hotel pages send no referrer, so a browser sends Origin "null" from them too.
    const own = await send(
      form("/hotel/sign-in/send", { email: "nobody@example.com" }, { "sec-fetch-site": "same-origin", origin: "null" }),
    );
    expect(own.status).toBe(303);
  });
});

describe("one hotel's pages", () => {
  it("change only the signed-in hotel, whatever the form says", async () => {
    const cookie = await signIn("front@hotel-alpina.ch");
    const response = await saveCheck(
      form("/hotel/check/save", { checkEmail: "Billing@Hotel-Alpina.ch", hotelId: seaside.id }, { cookie }),
    );
    expect(response.headers.get("location")).toBe("/hotel/perk");
    expect((await reload(alpina)).checkEmail).toBe("billing@hotel-alpina.ch");
    expect((await reload(seaside)).checkEmail).toBeNull();
  });

  it("send a device that isn't signed in to the sign-in page", async () => {
    for (const cookie of ["", "hotel_session=made-up"]) {
      const response = await saveCheck(form("/hotel/check/save", { checkEmail: "x@example.com" }, { cookie }));
      expect(response.headers.get("location")).toBe("/hotel/sign-in");
    }
    expect((await reload(seaside)).checkEmail).toBeNull();
  });

  it("won't finish another hotel's approval", async () => {
    const cookie = await signIn("front@hotel-alpina.ch");
    await db.insert(connectRequests).values({ state: "seaside-state", hotelId: seaside.id, verifier: "v" });
    const response = await approvalReturn(
      new NextRequest("http://localhost/hotel/connect/vayada?state=seaside-state&code=abc", { headers: { cookie } }),
      { params: Promise.resolve({ system: "vayada" }) },
    );
    expect(response.headers.get("location")).toMatch(/^\/hotel\/bookings\?error=This%20approval%20is%20too%20old/);
    expect(await getConnection(db, seaside.id)).toBeNull();
  });
});

describe("setting up", () => {
  it("sets up a SiteMinder hotel: its own copy address, where it goes, and the first email", async () => {
    const cookie = await signIn("front@hotel-alpina.ch");
    // Step 1 on the page: the finder looks behind the Book button.
    const web = pretendWebsites({
      "https://hotel-alpina.ch/": webPage(`<a href="https://direct-book.com/properties/hotelalpinadirect">Book now</a>`),
    });
    const finding = await findBookingSystem("hotel-alpina.ch", { fetch: web.fetch });
    expect(finding.system?.id).toBe("siteminder");

    // The hotel clicks "Yes, that's right".
    const saved = await saveWebsite(
      form(
        "/hotel/website/save",
        {
          website: finding.website,
          engine: "siteminder",
          foundEngine: "siteminder",
          page: finding.bookingPageUrl ?? "",
          pageWithCode: finding.bookingPageWithCode ?? "",
        },
        { cookie },
      ),
    );
    expect(saved.headers.get("location")).toBe("/hotel/bookings");
    const hotel = await reload(alpina);
    expect(hotel).toMatchObject({
      website: "https://hotel-alpina.ch/",
      bookingEngine: "siteminder",
      bookingSystem: "other",
      bookingPageUrl: "https://direct-book.com/properties/hotelalpinadirect?promotion_code={code}",
    });

    // Step 2 shows only the email-copy steps for SiteMinder.
    const step = await bookingsStep(db, hotel, mailboxFromEnv());
    expect(step).toMatchObject({ kind: "email-copies", label: "SiteMinder", firstEmailAt: null });
    if (step.kind !== "email-copies") throw new Error(step.kind);
    expect(step.copyTo).toContain("Reservation confirmation CC e-mail");
    expect(step.address).toMatch(/^1a2b3c\+[a-z0-9]+@inbound\.postmarkapp\.com$/);

    // The first copied email shows up.
    const token = step.address?.split("+")[1].split("@")[0] ?? "";
    await takeInEmail(db, {
      id: "first-email",
      token,
      from: "noreply@siteminder.example",
      to: step.address ?? "",
      subject: "New booking",
      sentAt: "Sat, 21 Nov 2026 10:00:00 +0000",
      text: "A booking",
      html: "",
    });
    expect((await bookingsStep(db, hotel, mailboxFromEnv())).kind === "email-copies").toBe(true);
    expect(await bookingsStep(db, hotel, mailboxFromEnv())).toMatchObject({ firstEmailAt: expect.any(Date) });

    // A creator's link fills in the code on SiteMinder's booking page.
    const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null });
    await addCreatorToHotel(db, { hotelId: alpina.id, creatorId: mia.id, slug: "mia-alpina", code: "MIA10" });
    expect((await followLink(db, "mia-alpina"))?.bookingLink).toBe(
      "https://direct-book.com/properties/hotelalpinadirect?promotion_code=MIA10",
    );
  });

  it("sets up a Lodgify hotel with its pasted key, on the pretend Lodgify", async () => {
    const cookie = await signIn("owner@seaside.example");
    const lodgify = createFakeLodgify({ deliver: async () => new Response(null, { status: 200 }) });
    vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
      const request = new Request(url, init);
      if (new URL(request.url).host !== "api.lodgify.test") throw new Error(`Not on the pretend Lodgify: ${request.url}`);
      return lodgify.handle(request);
    });

    // The hotel picks Lodgify from the list.
    await saveWebsite(form("/hotel/website/save", { website: "seaside.example", engine: "lodgify" }, { cookie }));
    let hotel = await reload(seaside);
    expect(hotel).toMatchObject({ bookingEngine: "lodgify", bookingSystem: "lodgify" });
    expect(await bookingsStep(db, hotel, null)).toMatchObject({
      kind: "paste-key",
      label: "Lodgify",
      fields: [{ name: "apiKey", label: "API key" }],
      codesByHand: true,
    });

    const wrong = await connectBookingSystem(form("/hotel/bookings/connect", { apiKey: "wrong-key" }, { cookie }));
    expect(wrong.headers.get("location")).toMatch(/^\/hotel\/bookings\?error=/);
    expect(await getConnection(db, seaside.id)).toBeNull();

    const right = await connectBookingSystem(form("/hotel/bookings/connect", { apiKey: fakeLodgifyKey }, { cookie }));
    expect(right.headers.get("location")).toBe("/hotel/bookings");
    hotel = await reload(seaside);
    expect(await bookingsStep(db, hotel, null)).toMatchObject({
      kind: "connected",
      connectedTo: "Seaside Cottage",
      codesByHand: true,
    });
    expect(lodgify.state.webhooks.map((webhook) => webhook.url)).toContain(
      `${baseUrl}/webhooks/lodgify/${seaside.id}?event=booking_change`,
    );

    // Connected, the booking system can't change on the hotel's pages.
    const changed = await saveWebsite(form("/hotel/website/save", { website: "seaside.example", engine: "siteminder" }, { cookie }));
    expect(changed.headers.get("location")).toMatch(/^\/hotel\/website\?error=You're%20connected%20to%20Lodgify/);
    expect((await reload(seaside)).bookingSystem).toBe("lodgify");
    expect((await db.select().from(hotels).where(eq(hotels.id, alpina.id)))[0].bookingSystem).toBe("other");
  });
});

describe("the fact sheet", () => {
  it("changes only the signed-in hotel's facts, whatever the form says", async () => {
    const cookie = await signIn("front@hotel-alpina.ch");
    await addFact(db, seaside.id, { topic: "pets", text: "No pets, sorry." });
    const [seasidePets] = (await getFactSheetPage(db, seaside.id)).facts;

    const changed = await saveFacts(form("/hotel/facts/save", { do: "change", fact: seasidePets.id, text: "Dogs welcome." }, { cookie }));
    expect(changed.headers.get("location")).toMatch(/^\/hotel\/facts\?error=That%20fact%20isn't%20on%20the%20fact%20sheet/);
    const removed = await saveFacts(form("/hotel/facts/save", { do: "remove", fact: seasidePets.id }, { cookie }));
    expect(removed.headers.get("location")).toMatch(/^\/hotel\/facts\?error=/);
    expect((await getFactSheet(db, seaside.id))?.facts).toEqual([
      { topic: "pets", text: "No pets, sorry.", sourceUrl: null, fixedByHotel: true },
    ]);

    const added = await saveFacts(form("/hotel/facts/save", { do: "add", topic: "pets", text: "Dogs welcome.", hotelId: seaside.id }, { cookie }));
    expect(added.headers.get("location")).toBe("/hotel/facts");
    await saveFacts(form("/hotel/facts/save", { do: "place", town: "Zermatt", country: "Switzerland", hotelId: seaside.id }, { cookie }));
    expect(await getFactSheet(db, alpina.id)).toMatchObject({
      town: "Zermatt",
      country: "Switzerland",
      facts: [{ topic: "pets", text: "Dogs welcome.", sourceUrl: null, fixedByHotel: true }],
    });
    expect(await getFactSheet(db, seaside.id)).toMatchObject({ town: null, facts: [{ text: "No pets, sorry." }] });

    // Its own fact it changes and removes.
    const [own] = (await getFactSheetPage(db, alpina.id)).facts;
    await saveFacts(form("/hotel/facts/save", { do: "change", fact: own.id, text: "Dogs welcome, for CHF 20 a night." }, { cookie }));
    expect((await getFactSheet(db, alpina.id))?.facts[0].text).toBe("Dogs welcome, for CHF 20 a night.");
    await saveFacts(form("/hotel/facts/save", { do: "remove", fact: own.id }, { cookie }));
    expect((await getFactSheet(db, alpina.id))?.facts).toEqual([]);
  });

  it("sends a device that isn't signed in to the sign-in page, and refuses other websites' forms", async () => {
    const cookie = await signIn("front@hotel-alpina.ch");
    for (const route of [saveFacts, readFacts]) {
      const notSignedIn = await route(form("/hotel/facts/save", { do: "add", topic: "other", text: "Free bikes." }));
      expect(notSignedIn.headers.get("location")).toBe("/hotel/sign-in");
      const crossSite = await route(
        form("/hotel/facts/save", { do: "add", topic: "other", text: "Free bikes." }, { cookie, "sec-fetch-site": "cross-site" }),
      );
      expect(crossSite.status).toBe(403);
    }
    expect((await getFactSheet(db, alpina.id))?.facts ?? []).toEqual([]);
  });

  it("reads the signed-in hotel's website after the response, and after it saves a new website", async () => {
    background.tasks = [];
    const alpinaCookie = await signIn("front@hotel-alpina.ch");

    // Without the AI, nothing is read, and the hotel sees why.
    background.reader = null;
    const off = await readFacts(form("/hotel/facts/read", {}, { cookie: alpinaCookie }));
    expect(off.headers.get("location")).toMatch(/^\/hotel\/facts\?error=Reading%20websites%20isn't%20switched%20on%20yet/);

    background.reader = fakeFactReader().reader;
    const read = await readFacts(form("/hotel/facts/read", { hotelId: seaside.id }, { cookie: alpinaCookie }));
    expect(read.headers.get("location")).toBe("/hotel/facts");
    expect(background.tasks).toHaveLength(1);
    expect((await getFactSheetPage(db, alpina.id)).reading).toBe(true);
    expect((await getFactSheetPage(db, seaside.id)).reading).toBe(false);

    // Pressed again while it's reading: the read already going on carries on.
    await readFacts(form("/hotel/facts/read", {}, { cookie: alpinaCookie }));
    expect(background.tasks).toHaveLength(1);

    // Seaside saves a new website in setup step 1.
    const seasideCookie = await signIn("owner@seaside.example");
    const saved = await saveWebsite(form("/hotel/website/save", { website: "seaside-cottage.example", engine: "lodgify" }, { cookie: seasideCookie }));
    expect(saved.headers.get("location")).toBe("/hotel/bookings");
    expect(background.tasks).toHaveLength(2);
    expect((await getFactSheetPage(db, seaside.id)).reading).toBe(true);
    background.reader = null;
  });
});
