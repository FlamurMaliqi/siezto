import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { createFakeLodgify, fakeLodgifyKey } from "@/dev/fake-lodgify";
import { lodgify } from "@/lib/booking-systems/lodgify";
import { listBookingsForHotel } from "@/server/bookings";
import { connectWithKey } from "@/server/connections";
import { createCreator } from "@/server/creators";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel } from "@/server/links";
import { POST } from "./route";

let hotelId: string;
let fake: ReturnType<typeof createFakeLodgify>;

// Sends a message to the route, the way Lodgify calls the hotel's address.
function post(request: Request) {
  const [, , system, hotel] = new URL(request.url).pathname.split("/");
  return POST(request, { params: Promise.resolve({ system, hotel }) });
}

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  process.env.LODGIFY_API_URL = "https://api.lodgify.test";
  fake = createFakeLodgify({ deliver: post });
  // The Lodgify connector calls the pretend Lodgify instead of the internet.
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => fake.handle(new Request(input, init)));

  const db = await getDb();
  const hotel = await createHotel(db, {
    name: "Seaside Cottage",
    bookingSystem: "lodgify",
    bookingPageUrl: "https://checkout.lodgify.com/seaside/501/reservation",
    discountPercent: 10,
    commissionBps: 1000,
  });
  hotelId = hotel.id;
  const creator = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId, creatorId: creator.id, slug: "mia-seaside", code: "MIA10" });
  fake.addPromotion("MIA10", 10);
  await connectWithKey(db, "lodgify", lodgify.connector(), {
    hotelId,
    values: { apiKey: fakeLodgifyKey },
    webhookUrl: `http://localhost/webhooks/lodgify/${hotelId}`,
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

it("takes in a signed booking at the hotel's own address", async () => {
  await fake.book({ code: "MIA10", arrival: "2026-12-01", departure: "2026-12-04" });

  expect(fake.state.sent).toEqual([{ event: "booking_new_any_status", result: "200" }]);
  expect(await listBookingsForHotel(await getDb(), hotelId)).toMatchObject([{ creatorName: "Mia", source: "lodgify" }]);
});

it("refuses a message without Lodgify's signature", async () => {
  const request = new Request(`http://localhost/webhooks/lodgify/${hotelId}`, {
    method: "POST",
    headers: { "ms-signature": `sha256=${"0".repeat(64)}` },
    body: "{}",
  });
  expect((await post(request)).status).toBe(401);
});

it("asks Lodgify to stop sending to a hotel that isn't connected", async () => {
  const request = new Request(`http://localhost/webhooks/lodgify/${randomUUID()}`, { method: "POST", body: "{}" });
  expect((await post(request)).status).toBe(410);
});

it("answers 404 for a booking system it doesn't know", async () => {
  const request = new Request(`http://localhost/webhooks/nobody/${hotelId}`, { method: "POST", body: "{}" });
  expect((await post(request)).status).toBe(404);
});
