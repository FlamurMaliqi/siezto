import { beforeAll, expect, it } from "vitest";
import { getDb } from "@/db";
import { createCreator } from "@/server/creators";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel } from "@/server/links";
import { GET } from "./route";

function follow(slug: string) {
  return GET(new Request(`http://localhost/${slug}`), { params: Promise.resolve({ slug }) });
}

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
});

it("sends the guest to the hotel's booking page with the code, without a cookie", async () => {
  const response = await follow("Mia-Alpina");

  expect(response.status).toBe(302);
  expect(response.headers.get("location")).toBe("https://alpina.booking.vayada.com/book?promoCode=MIA10");
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(response.headers.get("cache-control")).toBe("no-store");
});

it("answers unknown links with 404", async () => {
  expect((await follow("nobody")).status).toBe(404);
});
