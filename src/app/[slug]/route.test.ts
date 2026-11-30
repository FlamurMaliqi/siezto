import { beforeAll, expect, it } from "vitest";
import { getDb } from "@/db";
import { createCreator } from "@/server/creators";
import { createHotel, setPerkPage } from "@/server/hotels";
import { addCreatorToHotel, listLinksForHotel } from "@/server/links";
import { GET } from "./route";

function follow(slug: string) {
  return GET(new Request(`http://localhost/${slug}`), { params: Promise.resolve({ slug }) });
}

// The address the perk page's big button opens.
function bookButton(html: string) {
  return html.match(/<a class="book" href="([^"]*)"/)?.[1].replaceAll("&amp;", "&");
}

let alpinaId: string;
let creatorId: string;

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  const db = await getDb();
  const hotel = await createHotel(db, {
    name: "Hotel Alpina",
    bookingSystem: "vayada",
    bookingPageUrl: "https://alpina.booking.vayada.com",
    discountPercent: 10,
    commissionBps: 1000,
  });
  const creator = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId: hotel.id, creatorId: creator.id, slug: "mia-alpina", code: "MIA10" });
  alpinaId = hotel.id;
  creatorId = creator.id;
});

async function addHotel(name: string, bookingPageUrl: string, slug: string, perk: string | null) {
  const db = await getDb();
  const hotel = await createHotel(db, {
    name,
    bookingSystem: "other",
    bookingPageUrl,
    discountPercent: 15,
    commissionBps: 1000,
    perkPage: true,
    perk,
  });
  await addCreatorToHotel(db, { hotelId: hotel.id, creatorId, slug, code: `MIA${slug.length}` });
  return hotel.id;
}

it("sends the guest to the hotel's booking page with the code, without a cookie", async () => {
  const response = await follow("Mia-Alpina");

  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("https://alpina.booking.vayada.com/book?promoCode=MIA10");
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(response.headers.get("cache-control")).toBe("no-store");
});

it("shows the perk page instead once the hotel turns it on, and back when it's off", async () => {
  const db = await getDb();
  await setPerkPage(db, alpinaId, { perkPage: true, perk: "Free breakfast" });

  const response = await follow("mia-alpina");
  const html = await response.text();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
  expect(html).toContain("<h1 id=\"hotel\">Hotel Alpina</h1>");
  expect(html).toContain("Shared by Mia");
  expect(html).toContain("<strong>10%</strong>");
  expect(html).toContain("Free breakfast");
  expect(html).toContain('<span class="code" id="code" aria-labelledby="code-label">MIA10</span>');
  expect(html).toContain("It's filled in for you on the booking page.");
  expect(bookButton(html)).toBe("https://alpina.booking.vayada.com/book?promoCode=MIA10");
  // Nothing on the page stores anything or loads anything from elsewhere.
  expect(html).not.toMatch(/cookie|localStorage|sessionStorage|<img|<iframe|<link|src=/i);

  await setPerkPage(db, alpinaId, { perkPage: false, perk: "Free breakfast" });
  expect((await follow("mia-alpina")).status).toBe(302);
});

it("still counts the clicks on the perk page", async () => {
  const db = await getDb();
  const hotelId = await addHotel("Hotel Bergsee", "https://bergsee.ch/book?promo={code}", "mia-bergsee", null);
  await follow("mia-bergsee");
  await follow("mia-bergsee");

  expect(await listLinksForHotel(db, hotelId)).toMatchObject([{ clicks: 2 }]);
});

it("fills the code into the button's address where the booking page takes it", async () => {
  await addHotel("Hotel Seeblick", "https://hotel-seeblick.ch/book?lang=de&promo={code}", "mia-seeblick", null);
  const html = await (await follow("mia-seeblick")).text();

  expect(bookButton(html)).toBe("https://hotel-seeblick.ch/book?lang=de&promo=MIA12");
  expect(html).not.toContain('class="perk"');
});

it("tells the guest to type the code in when the booking page can't take it", async () => {
  await addHotel("Hotel Lago", "https://hotel-lago.it/prenota", "mia-lago", null);
  const html = await (await follow("mia-lago")).text();

  expect(bookButton(html)).toBe("https://hotel-lago.it/prenota");
  expect(html).toContain("MIA8");
  expect(html).toContain("Copy it, then enter it as the promo code when you book.");
});

it("shows names as text, never as HTML", async () => {
  await addHotel('<b>Hotel "Sole"</b>', "https://sole.it/book", "mia-sole", "<script>alert(1)</script>");
  const html = await (await follow("mia-sole")).text();

  expect(html).toContain("&lt;b&gt;Hotel &quot;Sole&quot;&lt;/b&gt;");
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).not.toContain("<b>");
});

it("answers unknown links with 404", async () => {
  expect((await follow("nobody")).status).toBe(404);
});

it("counts a click on an Instagram answer's link without changing where it goes", async () => {
  const db = await getDb();
  const { instagramMessages } = await import("@/db/schema");
  const [answer] = await db
    .insert(instagramMessages)
    .values({ creatorId, externalId: "m-1", kind: "message", sentAt: new Date(), outcome: "answered", hotelId: alpinaId, clickTag: "tag123" })
    .returning();
  const plain = await follow("mia-alpina");
  const tagged = await GET(new Request("http://localhost/mia-alpina?a=tag123"), { params: Promise.resolve({ slug: "mia-alpina" }) });
  expect(tagged.status).toBe(plain.status);
  expect(tagged.headers.get("location")).toBe(plain.headers.get("location"));
  expect(tagged.headers.get("set-cookie")).toBeNull();
  const { eq } = await import("drizzle-orm");
  const [counted] = await db.select().from(instagramMessages).where(eq(instagramMessages.id, answer.id));
  expect(counted.clicks).toBe(1);
});
