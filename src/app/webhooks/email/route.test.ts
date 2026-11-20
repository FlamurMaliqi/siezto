import { afterAll, beforeAll, expect, it } from "vitest";
import { getDb } from "@/db";
import { createFakePostmark, fakePostmarkServer } from "@/dev/fake-postmark";
import { sampleEmails } from "@/dev/sample-booking-emails";
import { createPostmarkMailbox } from "@/lib/email-copies/postmark";
import { listBookingsForHotel } from "@/server/bookings";
import { createCreator } from "@/server/creators";
import { getEmailCopies, listEmailsForHotel, turnOnEmailCopies } from "@/server/email-copies";
import { createHotel } from "@/server/hotels";
import { addCreatorToHotel } from "@/server/links";
import { POST } from "./route";

const fake = createFakePostmark();
let hotelId: string;
let address: string;

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  Object.assign(process.env, {
    POSTMARK_INBOUND_ADDRESS: fakePostmarkServer.inboundAddress,
    POSTMARK_WEBHOOK_PASSWORD: fakePostmarkServer.webhookPassword,
  });
  // No ANTHROPIC_API_KEY: tests never call the real AI, so the email waits unread.
  delete process.env.ANTHROPIC_API_KEY;
  const db = await getDb();
  const hotel = await createHotel(db, {
    name: "Hotel Alpina",
    bookingSystem: "other",
    bookingPageUrl: "https://hotel-alpina.example/book",
    discountPercent: 10,
    commissionBps: 1000,
  });
  const creator = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  await addCreatorToHotel(db, { hotelId: hotel.id, creatorId: creator.id, slug: "mia-alpina", code: "MIA10" });
  await turnOnEmailCopies(db, hotel.id);
  const copies = await getEmailCopies(db, hotel.id);
  address = createPostmarkMailbox({ ...fakePostmarkServer }).addressFor(copies?.token ?? "");
  hotelId = hotel.id;
});

afterAll(() => {
  delete process.env.POSTMARK_INBOUND_ADDRESS;
  delete process.env.POSTMARK_WEBHOOK_PASSWORD;
});

it("refuses an email without the webhook password", async () => {
  const message = fake.receive(sampleEmails.siteMinderBooking, address);
  expect((await POST(fake.webhookRequest(message, "someone-else"))).status).toBe(401);
  expect(await listEmailsForHotel(await getDb(), hotelId)).toEqual([]);
});

it("keeps an email posted with the password, once", async () => {
  const message = fake.receive(sampleEmails.siteMinderBooking, address);
  expect((await POST(fake.webhookRequest(message))).status).toBe(200);
  expect((await POST(fake.webhookRequest(message))).status).toBe(200);

  expect(await listEmailsForHotel(await getDb(), hotelId)).toMatchObject([
    { subject: sampleEmails.siteMinderBooking.subject, outcome: "unread" },
  ]);
  expect(await listBookingsForHotel(await getDb(), hotelId)).toEqual([]);
});

it("answers 404 when email copies aren't set up on this server", async () => {
  const saved = process.env.POSTMARK_INBOUND_ADDRESS;
  delete process.env.POSTMARK_INBOUND_ADDRESS;
  const message = fake.receive(sampleEmails.siteMinderBooking, address);
  expect((await POST(fake.webhookRequest(message))).status).toBe(404);
  process.env.POSTMARK_INBOUND_ADDRESS = saved;
});
