import { createHmac } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { getDb } from "@/db";
import { connections } from "@/db/schema";
import { fakeVayadaApp } from "@/dev/fake-vayada";
import { listBookingsForHotel } from "@/server/bookings";
import { createCreator } from "@/server/creators";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel } from "@/server/links";
import { POST } from "./route";

let hotelId: string;

function post(system: string, body: object, options: { secret?: string; at?: number } = {}) {
  const text = JSON.stringify(body);
  const time = Math.floor((options.at ?? Date.now()) / 1000);
  const signature = createHmac("sha256", options.secret ?? fakeVayadaApp.webhookSecret)
    .update(`${time}.${text}`)
    .digest("hex");
  const request = new Request(`http://localhost/webhooks/${system}`, {
    method: "POST",
    headers: { "vayada-signature": `t=${time},v1=${signature}` },
    body: text,
  });
  return POST(request, { params: Promise.resolve({ system }) });
}

const confirmed = {
  id: "e-1",
  type: "booking.confirmed",
  occurredAt: "2026-11-05T18:22:00Z",
  hotelId: "hotel-alpina",
  booking: {
    bookingId: "b-1",
    reference: "VAY-8F3K2",
    version: 1,
    status: "confirmed",
    promoCode: "MIA10",
    promoCodeId: "p-1",
    checkIn: "2026-12-01",
    checkOut: "2026-12-04",
    roomCount: 1,
    currency: "EUR",
    totalAmount: "420.00",
    extrasAmount: "30.00",
    discountAmount: "46.67",
  },
};

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  Object.assign(process.env, {
    VAYADA_API_URL: "https://api.vayada.test",
    VAYADA_ADMIN_URL: "https://admin.vayada.test",
    VAYADA_CLIENT_ID: fakeVayadaApp.clientId,
    VAYADA_CLIENT_SECRET: fakeVayadaApp.clientSecret,
    VAYADA_WEBHOOK_SECRET: fakeVayadaApp.webhookSecret,
  });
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
  await db.insert(connections).values({
    hotelId: hotel.id,
    bookingSystem: "vayada",
    externalHotelId: "hotel-alpina",
    externalHotelName: "Hotel Alpina",
  });
  hotelId = hotel.id;
});

it("refuses a booking update without Vayada's signature", async () => {
  expect((await post("vayada", confirmed, { secret: "someone-else" })).status).toBe(401);
  expect((await post("vayada", confirmed, { at: Date.now() - 10 * 60 * 1000 })).status).toBe(401);
  expect(await listBookingsForHotel(await getDb(), hotelId)).toEqual([]);
});

it("takes in a signed booking update", async () => {
  expect((await post("vayada", confirmed)).status).toBe(200);
  expect(await listBookingsForHotel(await getDb(), hotelId)).toMatchObject([
    { reference: "VAY-8F3K2", creatorName: "Mia", amountCents: 42000, extrasCents: 3000, source: "vayada" },
  ]);
});

it("answers 404 for a booking system it doesn't know", async () => {
  expect((await post("nobody", confirmed)).status).toBe(404);
});
