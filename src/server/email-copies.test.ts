import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { bookingEmails } from "@/db/schema";
import { fakeEmailReader } from "@/dev/fake-email-reader";
import { pretendPostmark } from "@/dev/fake-postmark";
import { type SampleEmail, sampleEmails } from "@/dev/sample-booking-emails";
import { addBooking, listBookingsForHotel } from "./bookings";
import { createCreator } from "./creators";
import {
  fetchEmails,
  getEmail,
  getEmailCopies,
  latestEmailPerBooking,
  listEmailsForHotel,
  listEmailsToCheck,
  markEmailChecked,
  readNewEmails,
  takeInEmail,
  turnOffEmailCopies,
  turnOnEmailCopies,
} from "./email-copies";
import { InputError } from "./errors";
import { createHotel } from "./hotels";
import { addCreatorToHotel, listCodesForHotel, replaceCode } from "./links";

const day = 24 * 60 * 60 * 1000;

let db: Db;
let postmark: ReturnType<typeof pretendPostmark>;
let ai: ReturnType<typeof fakeEmailReader>;
let clock: { now: number };
// Hotel Alpina is on SiteMinder, Seehof Lodge on Cloudbeds. Both are "Other" here.
let alpina: { id: string; address: string };
let seehof: { id: string; address: string };
let miaLinkId: string;

async function hotelWithCopies(name: string) {
  const hotel = await createHotel(db, {
    name,
    bookingSystem: "other",
    bookingPageUrl: "https://example.com/book?promo={code}",
    discountPercent: 10,
    commissionBps: 1000,
  });
  await turnOnEmailCopies(db, hotel.id);
  const copies = await getEmailCopies(db, hotel.id);
  return { id: hotel.id, address: postmark.mailbox.addressFor(copies?.token ?? "") };
}

// The hotel's booking system copies an email to the hotel's address, and
// Creator Links fetches it.
async function copy(sample: SampleEmail, to: { address: string }) {
  postmark.fake.receive(sample, to.address);
  return fetchEmails(db, postmark.mailbox, ai.reader);
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  clock = { now: Date.now() };
  postmark = pretendPostmark({ now: () => clock.now });
  ai = fakeEmailReader(Object.values(sampleEmails));
  alpina = await hotelWithCopies("Hotel Alpina");
  seehof = await hotelWithCopies("Seehof Lodge");
  const mia = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  const sara = await createCreator(db, { name: "Sara", handle: "sara", email: null });
  miaLinkId = (await addCreatorToHotel(db, { hotelId: alpina.id, creatorId: mia.id, slug: "mia-alpina", code: "MIA10" })).id;
  await addCreatorToHotel(db, { hotelId: seehof.id, creatorId: sara.id, slug: "sara-seehof", code: "SARA15" });
});

describe("a hotel's address", () => {
  it("gives each hotel its own address on the mailbox", async () => {
    expect(alpina.address).toMatch(/^fake1a2b3c\+[a-z2-9]{12}@inbound\.postmarkapp\.com$/);
    expect(seehof.address).not.toBe(alpina.address);
  });

  it("keeps the address when copies are turned off and on again", async () => {
    const before = await getEmailCopies(db, alpina.id);
    await turnOffEmailCopies(db, alpina.id);
    expect(await getEmailCopies(db, alpina.id)).toMatchObject({ turnedOffAt: expect.any(Date) });
    await turnOnEmailCopies(db, alpina.id);
    expect(await getEmailCopies(db, alpina.id)).toMatchObject({ token: before?.token, turnedOffAt: null });
  });

  it("is only for hotels whose booking system doesn't report bookings itself", async () => {
    const hotel = await createHotel(db, {
      name: "Vayada hotel",
      bookingSystem: "vayada",
      bookingPageUrl: "https://alpina.booking.vayada.com",
      discountPercent: 10,
      commissionBps: 1000,
    });
    await expect(turnOnEmailCopies(db, hotel.id)).rejects.toBeInstanceOf(InputError);
  });
});

describe("reading copied emails", () => {
  it("books a SiteMinder email on the right hotel, with the right code, dates and amount", async () => {
    expect(await copy(sampleEmails.siteMinderBooking, alpina)).toEqual({ fetched: 1, read: 1, failed: 0 });

    expect(await listBookingsForHotel(db, alpina.id)).toMatchObject([
      {
        reference: "HA-1048372",
        code: "MIA10",
        creatorName: "Mia",
        checkIn: "2026-12-01",
        checkOut: "2026-12-04",
        // The room and the extras; the commission is on the room only.
        amountCents: 42300,
        extrasCents: 4500,
        currency: "EUR",
        status: "confirmed",
        source: "email",
      },
    ]);
    expect(await listBookingsForHotel(db, seehof.id)).toEqual([]);
    // The AI gets the email's HTML as text, with each table row on one line.
    expect(ai.state.read[0].text).toContain("Promo Code | MIA10");
    expect(ai.state.read[0].text).not.toContain("<td>");

    const [email] = await listEmailsForHotel(db, alpina.id);
    expect(email).toMatchObject({ outcome: "booked", note: "Booked with MIA10.", bookingReference: "HA-1048372" });
    // The email is kept as received, and the booking links to it.
    expect(await getEmail(db, alpina.id, email.id)).toMatchObject({
      subject: sampleEmails.siteMinderBooking.subject,
      fromAddress: sampleEmails.siteMinderBooking.from,
      toAddress: "anna.keller@example.com",
      htmlBody: sampleEmails.siteMinderBooking.html,
      reading: sampleEmails.siteMinderBooking.reading,
    });
    const [booking] = await listBookingsForHotel(db, alpina.id);
    expect((await latestEmailPerBooking(db, alpina.id)).get(booking.id)).toBe(email.id);
  });

  it("books a Cloudbeds email and takes in its change", async () => {
    await copy(sampleEmails.cloudbedsBooking, seehof);
    expect(await listBookingsForHotel(db, seehof.id)).toMatchObject([
      { reference: "5839201744", code: "SARA15", checkIn: "2026-12-10", checkOut: "2026-12-13", amountCents: 55000, currency: "USD" },
    ]);

    await copy(sampleEmails.cloudbedsChange, seehof);
    expect(await listBookingsForHotel(db, seehof.id)).toMatchObject([
      { reference: "5839201744", code: "SARA15", checkOut: "2026-12-14", amountCents: 72000, extrasCents: 4000, status: "confirmed" },
    ]);
    expect(await listEmailsForHotel(db, seehof.id)).toMatchObject([
      { outcome: "updated", note: "Updated the booking." },
      { outcome: "booked" },
    ]);
  });

  it("marks a booking cancelled when the cancellation email comes", async () => {
    await copy(sampleEmails.siteMinderBooking, alpina);
    await copy(sampleEmails.siteMinderCancellation, alpina);

    const [booking] = await listBookingsForHotel(db, alpina.id);
    expect(booking).toMatchObject({ reference: "HA-1048372", status: "cancelled", code: "MIA10", amountCents: 42300 });
    const [cancellation] = await listEmailsForHotel(db, alpina.id);
    expect(cancellation).toMatchObject({ outcome: "updated", note: "Cancelled the booking.", bookingReference: "HA-1048372" });
    expect((await latestEmailPerBooking(db, alpina.id)).get(booking.id)).toBe(cancellation.id);
  });

  it("cancels a booking that was typed in by hand", async () => {
    const [code] = await listCodesForHotel(db, alpina.id);
    await addBooking(db, {
      hotelId: alpina.id,
      codeId: code.id,
      reference: "HA-1048372",
      checkIn: "2026-12-01",
      checkOut: "2026-12-04",
      amountCents: 37800,
      currency: "EUR",
      status: "confirmed",
    });
    await copy(sampleEmails.siteMinderCancellation, alpina);

    expect(await listBookingsForHotel(db, alpina.id)).toMatchObject([{ status: "cancelled", source: "manual" }]);
  });

  it("puts an email the AI isn't sure about on the check-by-hand list", async () => {
    await copy(sampleEmails.siteMinderUnclear, alpina);

    expect(await listBookingsForHotel(db, alpina.id)).toEqual([]);
    const [toCheck] = await listEmailsToCheck(db, alpina.id);
    expect(toCheck).toMatchObject({
      subject: sampleEmails.siteMinderUnclear.subject,
      note: "The email shows two promo codes, MIA10 and SARA15.",
    });

    await markEmailChecked(db, alpina.id, toCheck.id);
    expect(await listEmailsToCheck(db, alpina.id)).toEqual([]);
    expect(await listEmailsForHotel(db, alpina.id)).toMatchObject([{ outcome: "check", checkedAt: expect.any(Date) }]);
  });

  it("checks by hand when what the AI read isn't in the email", async () => {
    const invented = { ...sampleEmails.cloudbedsWithoutCode, reading: { ...sampleEmails.cloudbedsWithoutCode.reading, code: "SARA15" } };
    ai = fakeEmailReader([invented]);
    await copy(invented, seehof);

    expect(await listBookingsForHotel(db, seehof.id)).toEqual([]);
    expect(await listEmailsToCheck(db, seehof.id)).toMatchObject([
      { note: "The AI read the code SARA15, but the email doesn't say it." },
    ]);
  });

  it("ignores bookings without a creator's code, and emails that aren't bookings", async () => {
    await copy(sampleEmails.cloudbedsWithoutCode, seehof);
    await copy(sampleEmails.siteMinderInvoice, alpina);

    expect(await listBookingsForHotel(db, seehof.id)).toEqual([]);
    expect(await listBookingsForHotel(db, alpina.id)).toEqual([]);
    expect(await listEmailsForHotel(db, seehof.id)).toMatchObject([{ outcome: "not_ours", note: "No creator's code." }]);
    expect(await listEmailsForHotel(db, alpina.id)).toMatchObject([{ outcome: "not_a_booking" }]);
    // A cancellation of a booking that isn't here changes nothing.
    await copy(sampleEmails.siteMinderCancellation, alpina);
    expect(await listEmailsForHotel(db, alpina.id)).toMatchObject([{ outcome: "not_ours" }, { outcome: "not_a_booking" }]);
  });

  it("counts a retired code, like the bookings typed in by hand", async () => {
    await replaceCode(db, { hotelId: alpina.id, linkId: miaLinkId, code: "MIA15" });
    await copy(sampleEmails.siteMinderBooking, alpina);

    expect(await listBookingsForHotel(db, alpina.id)).toMatchObject([{ code: "MIA10", creatorName: "Mia" }]);
  });

  it("ignores a code from another hotel", async () => {
    // SARA15 is a code at Seehof Lodge, not at Hotel Alpina.
    const elsewhere = {
      ...sampleEmails.cloudbedsBooking,
      subject: "Reservation Confirmation - Hotel Alpina - #5839201744",
    };
    ai = fakeEmailReader([elsewhere]);
    await copy(elsewhere, alpina);

    expect(await listBookingsForHotel(db, alpina.id)).toEqual([]);
    expect(await listEmailsForHotel(db, alpina.id)).toMatchObject([
      { outcome: "not_ours", note: "Its code SARA15 isn't one of this hotel's creator codes." },
    ]);
  });

  it("reads an email again later when the AI is down", async () => {
    ai.state.down = true;
    expect(await copy(sampleEmails.siteMinderBooking, alpina)).toEqual({ fetched: 1, read: 0, failed: 1 });
    expect(await listEmailsForHotel(db, alpina.id)).toMatchObject([
      { outcome: "unread", note: "The AI answered with error 529. It reads the email again later." },
    ]);

    ai.state.down = false;
    expect(await readNewEmails(db, ai.reader)).toEqual({ read: 1, failed: 0 });
    expect(await listBookingsForHotel(db, alpina.id)).toMatchObject([{ reference: "HA-1048372" }]);
  });

  it("keeps emails unread when there's no AI to read them", async () => {
    postmark.fake.receive(sampleEmails.siteMinderBooking, alpina.address);
    expect(await fetchEmails(db, postmark.mailbox, null)).toEqual({ fetched: 1, read: 0, failed: 0 });
    expect(await listEmailsForHotel(db, alpina.id)).toMatchObject([{ outcome: "unread" }]);
  });
});

describe("taking emails in", () => {
  it("counts an email once, whether the webhook or a fetch brings it", async () => {
    const message = postmark.fake.receive(sampleEmails.siteMinderBooking, alpina.address);
    const email = await postmark.mailbox.readWebhook(postmark.fake.webhookRequest(message));
    expect(email).not.toBeNull();
    expect(await takeInEmail(db, email!)).toEqual(expect.any(String));
    expect(await takeInEmail(db, email!)).toBeNull();

    expect(await fetchEmails(db, postmark.mailbox, ai.reader)).toEqual({ fetched: 0, read: 1, failed: 0 });
    expect(await db.select().from(bookingEmails)).toHaveLength(1);
  });

  it("drops emails to an address no hotel has, and to hotels with copies off", async () => {
    await turnOffEmailCopies(db, seehof.id);
    postmark.fake.receive(sampleEmails.cloudbedsBooking, seehof.address);
    postmark.fake.receive(sampleEmails.siteMinderBooking, postmark.mailbox.addressFor("nobodyshotel"));
    postmark.fake.receive(sampleEmails.siteMinderBooking, "fake1a2b3c@inbound.postmarkapp.com");

    expect(await fetchEmails(db, postmark.mailbox, ai.reader)).toEqual({ fetched: 0, read: 0, failed: 0 });
    expect(await db.select().from(bookingEmails)).toEqual([]);
  });

  it("fetches what came since the last fetch, also emails whose webhook failed", async () => {
    clock.now = Date.now() - 3 * day;
    await copy(sampleEmails.siteMinderBooking, alpina);

    clock.now = Date.now();
    postmark.fake.receive(sampleEmails.cloudbedsBooking, seehof.address, "failed");
    expect(await fetchEmails(db, postmark.mailbox, ai.reader)).toEqual({ fetched: 1, read: 1, failed: 0 });
    expect(await listBookingsForHotel(db, seehof.id)).toMatchObject([{ reference: "5839201744" }]);
  });
});
