"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { type Db, getDb } from "@/db";
import { bookingStatuses } from "@/db/schema";
import {
  BookingSystemError,
  bookingSystemNames,
  type Connector,
  connectorFor,
  connectsWithKey,
} from "@/lib/booking-systems";
import { websiteUrl } from "@/lib/careful-web";
import { MailboxError, mailboxFromEnv, readerFromEnv } from "@/lib/email-copies";
import { factReaderFromEnv } from "@/lib/hotel-facts";
import { parseAmountToCents, parsePercentToBps } from "@/lib/money";
import { normalizeCode, normalizeHandle, normalizeSlug, suggestCode, suggestSlug } from "@/lib/naming";
import { billMonth, markInvoicePaid, markPayoutPaid } from "@/server/billing";
import { addBooking, setBookingStatus } from "@/server/bookings";
import { catchUp, connectWithKey, disconnectHotel, sendCodes, startConnecting } from "@/server/connections";
import { inviteCreatorEmail } from "@/server/creator-sign-in";
import { createCreator, getCreator, setPayoutDetails } from "@/server/creators";
import { fetchEmails, markEmailChecked, turnOffEmailCopies, turnOnEmailCopies } from "@/server/email-copies";
import { InputError, isUniqueViolation } from "@/server/errors";
import { outboxMailer } from "@/server/email";
import { addFact, changeFact, removeFact, setPlace } from "@/server/hotel-facts";
import { inviteHotelEmail } from "@/server/hotel-sign-in";
import { createHotel, getHotel, setCheckEmail, setPerkPage, setWebsite } from "@/server/hotels";
import { addCreatorToHotel, replaceCode } from "@/server/links";
import { runDueToday } from "@/server/monthly-checks";
import { connectReturnUrl, hotelWebhookUrl, publicBaseUrl } from "@/server/public-url";
import { readFactsLater, readNewWebsiteLater } from "@/server/read-facts-later";

// The admin's forms post here. A mistake sends the person back to the form's
// page with the message in ?error=, which the page shows above its forms.

const codeRule = "Codes are 3 to 20 letters or numbers, like MIA10.";
const discountRule = "The discount is a whole percentage from 1 to 90.";

// The perk page's checkbox and the perk, in the hotel forms.
const perkFields = {
  perkPage: z
    .literal("on")
    .optional()
    .transform((checked) => checked === "on"),
  perk: z
    .string()
    .trim()
    .max(60, { error: "Keep the perk short, like Free breakfast." })
    .optional()
    .transform((perk) => perk || null),
};

const hotelForm = z
  .object({
    name: z.string().trim().min(1, { error: "Give the hotel a name." }),
    bookingSystem: z.enum(bookingSystemNames, { error: "Pick the hotel's booking system." }),
    // Kept whole: another booking system's address may say where the code goes.
    bookingPageUrl: z.url({ protocol: /^https$/, error: "Enter the booking page's address, starting with https://." }),
    discountPercent: z.coerce
      .number({ error: discountRule })
      .int({ error: discountRule })
      .min(1, { error: discountRule })
      .max(90, { error: discountRule }),
    commissionPercent: field(readCommission, "The commission is a percentage like 10 or 8.5."),
    creatorPercent: field(readShare, "The creator's share is a percentage like 8 or 7.5."),
    ...perkFields,
  })
  .refine((hotel) => hotel.creatorPercent <= hotel.commissionPercent, {
    error: "The creator's share can't be more than the commission.",
  });

const creatorForm = z.object({
  name: z.string().trim().min(1, { error: "Give the creator a name." }),
  handle: field(normalizeHandle, "Handles are 2 to 30 lowercase letters, numbers or dashes, like mia."),
  email: z
    .string()
    .trim()
    .refine((email) => email === "" || z.email().safeParse(email).success, { error: "Check the email address." })
    .transform((email) => email || null),
  payoutDetails: z
    .string()
    .trim()
    .transform((details) => details || null),
});

const linkForm = z.object({
  creatorId: z.string().min(1, { error: "Pick a creator." }),
  code: z.string().trim(),
  slug: z.string().trim(),
});

const bookingForm = z
  .object({
    codeId: z.string().min(1, { error: "Pick the code the guest used." }),
    reference: z.string().trim().min(1, { error: "Enter the booking's reference." }),
    checkIn: z.iso.date({ error: "Enter the check-in date." }),
    checkOut: z.iso.date({ error: "Enter the check-out date." }),
    amount: field(parseAmountToCents, "Enter the amount, like 420 or 420.50."),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, { error: "Use a 3-letter currency, like EUR." }),
    status: z.enum(bookingStatuses, { error: "Pick a status." }),
  })
  .refine((booking) => booking.checkOut > booking.checkIn, {
    error: "The check-out has to be after the check-in.",
  });

export async function createHotelAction(formData: FormData) {
  const back = "/admin/hotels";
  const { commissionPercent, creatorPercent, ...hotel } = parse(hotelForm, formData, back);
  const db = await getDb();
  const created = await attempt(back, () =>
    createHotel(db, { ...hotel, commissionBps: commissionPercent, creatorBps: creatorPercent }),
  );
  redirect(`/admin/hotels/${created.id}`);
}

export async function setPerkPageAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const input = parse(z.object(perkFields), formData, back);
  const db = await getDb();
  await attempt(back, () => setPerkPage(db, hotelId, input));
  redirect(back);
}

export async function createCreatorAction(formData: FormData) {
  const back = "/admin/creators";
  const creator = parse(creatorForm, formData, back);
  const db = await getDb();
  await attempt(back, () => createCreator(db, creator), "Another creator already has that handle.");
  redirect(back);
}

export async function addCreatorToHotelAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const input = parse(linkForm, formData, back);
  const db = await getDb();
  const [hotel, creator] = await Promise.all([getHotel(db, hotelId), getCreator(db, input.creatorId)]);
  if (!hotel || !creator) fail(back, "Pick a creator.");
  const code = normalizeCode(input.code || suggestCode(creator.handle, hotel.discountPercent));
  if (!code) fail(back, codeRule);
  const slug = normalizeSlug(input.slug || suggestSlug(creator.handle, hotel.name));
  if (!slug) fail(back, "Links are lowercase letters, numbers and dashes, like mia-hotel-alpina.");
  await attempt(
    back,
    () => addCreatorToHotel(db, { hotelId: hotel.id, creatorId: creator.id, slug, code }),
    "This creator is already at this hotel, or that link or code is taken.",
  );
  const connector = connectorFor(hotel.bookingSystem);
  if (connector) await sendCodesOrFail(back, db, connector, hotel.id);
  redirect(back);
}

export async function replaceCodeAction(hotelId: string, linkId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const code = normalizeCode(String(formData.get("code") ?? ""));
  if (!code) fail(back, codeRule);
  const db = await getDb();
  await attempt(
    back,
    () => replaceCode(db, { hotelId, linkId, code }),
    "That code was already used at this hotel. Pick a new one.",
  );
  const hotel = await getHotel(db, hotelId);
  const connector = hotel && connectorFor(hotel.bookingSystem);
  if (connector) await sendCodesOrFail(back, db, connector, hotelId);
  redirect(back);
}

export async function addBookingAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const { amount, ...booking } = parse(bookingForm, formData, back);
  const db = await getDb();
  await attempt(
    back,
    () => addBooking(db, { ...booking, hotelId, amountCents: amount }),
    "This hotel already has a booking with that reference.",
  );
  redirect(back);
}

export async function setBookingStatusAction(hotelId: string, bookingId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const status = z.enum(bookingStatuses).safeParse(formData.get("status"));
  if (!status.success) fail(back, "Pick a status.");
  const db = await getDb();
  await attempt(back, () => setBookingStatus(db, { hotelId, bookingId, status: status.data }));
  redirect(back);
}

export async function setPayoutDetailsAction(creatorId: string, formData: FormData) {
  const back = "/admin/creators";
  const details = String(formData.get("payoutDetails") ?? "").trim();
  if (!details) fail(back, "Enter where the creator's money goes, like an IBAN or a PayPal address.");
  const db = await getDb();
  await attempt(back, () => setPayoutDetails(db, creatorId, details));
  redirect(back);
}

export async function billMonthAction(formData: FormData) {
  const back = "/admin/billing";
  const db = await getDb();
  await attempt(back, () => billMonth(db, String(formData.get("month") ?? "")));
  redirect(back);
}

// Where the hotel's monthly check goes. An empty field removes it.
export async function setCheckEmailAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const email = String(formData.get("checkEmail") ?? "").trim();
  if (email !== "" && !z.email().safeParse(email).success) fail(back, "Check the email address.");
  const db = await getDb();
  await attempt(back, () => setCheckEmail(db, hotelId, email || null));
  redirect(back);
}

// The hotel's own website. Once it's saved, the AI reads it for the fact
// sheet in the background (CRE-22). An empty field removes it.
export async function setWebsiteAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const typed = String(formData.get("website") ?? "").trim();
  const website = typed ? websiteUrl(typed) : null;
  if (typed && !website) fail(back, "Enter the hotel's website, like hotel-alpina.ch.");
  const db = await getDb();
  const before = (await getHotel(db, hotelId))?.website ?? null;
  await attempt(back, () => setWebsite(db, hotelId, website?.href ?? null));
  await readNewWebsiteLater(db, hotelId, before);
  redirect(back);
}

// Reads the hotel's website again for its fact sheet, in the background.
export async function readFactsAction(hotelId: string) {
  const back = `/admin/hotels/${hotelId}`;
  if (!factReaderFromEnv()) fail(back, "Set ANTHROPIC_API_KEY, so the AI reads hotel websites.");
  const db = await getDb();
  const hotel = await getHotel(db, hotelId);
  if (!hotel) fail("/admin/hotels", "That hotel doesn't exist.");
  if (!hotel.website) fail(back, "Add the hotel's website first.");
  // A read that's already going on carries on.
  await readFactsLater(db, hotel.id);
  redirect(back);
}

// The admin fixes the fact sheet the same way the hotel does on its own
// page: a fact fixed here counts as fixed by hand, so a re-read keeps it.
export async function addFactAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const db = await getDb();
  await attempt(back, () =>
    addFact(db, hotelId, { topic: String(formData.get("topic") ?? ""), text: String(formData.get("text") ?? "") }),
  );
  redirect(back);
}

export async function changeFactAction(hotelId: string, factId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const db = await getDb();
  await attempt(back, () => changeFact(db, hotelId, factId, String(formData.get("text") ?? "")));
  redirect(back);
}

export async function removeFactAction(hotelId: string, factId: string) {
  const back = `/admin/hotels/${hotelId}`;
  const db = await getDb();
  await attempt(back, () => removeFact(db, hotelId, factId));
  redirect(back);
}

export async function setPlaceAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const db = await getDb();
  await attempt(back, () =>
    setPlace(db, hotelId, { town: String(formData.get("town") ?? ""), country: String(formData.get("country") ?? "") }),
  );
  redirect(back);
}

// Lets the hotel's email sign in on the hotel's own pages, and sends it a
// sign-in email. It waits in the Outbox until a real email service is set up.
export async function inviteHotelAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const db = await getDb();
  await attempt(back, async () =>
    inviteHotelEmail(db, outboxMailer(db), {
      hotelId,
      email: String(formData.get("email") ?? ""),
      baseUrl: await publicBaseUrl(),
    }),
  );
  redirect(`${back}?invited=1`);
}

// Lets the creator's email sign in on the creator's own pages, and sends it
// a sign-in email. It waits in the Outbox until a real email service is set up.
export async function inviteCreatorAction(creatorId: string, formData: FormData) {
  const back = "/admin/creators";
  const db = await getDb();
  await attempt(back, async () =>
    inviteCreatorEmail(db, outboxMailer(db), {
      creatorId,
      email: String(formData.get("email") ?? ""),
      baseUrl: await publicBaseUrl(),
    }),
  );
  redirect(`${back}?invited=1`);
}

// What `npm run daily` does, for a laptop: there the embedded database can't
// be shared with a running app.
export async function runDueTodayAction() {
  const back = "/admin/billing";
  const db = await getDb();
  const { problems } = await attempt(back, async () => runDueToday(db, outboxMailer(db), await publicBaseUrl()));
  if (problems.length > 0) fail(back, `Some lists weren't sent. ${problems.join(" ")}`);
  redirect(back);
}

export async function markInvoicePaidAction(invoiceId: string) {
  const back = "/admin/billing";
  const db = await getDb();
  await attempt(back, () => markInvoicePaid(db, invoiceId));
  redirect(back);
}

export async function markPayoutPaidAction(payoutId: string) {
  const back = "/admin/billing";
  const db = await getDb();
  await attempt(back, () => markPayoutPaid(db, payoutId));
  redirect(back);
}

// Sends the hotel to its booking system to approve Creator Links.
export async function connectAction(hotelId: string) {
  const { db, hotel, connector } = await hotelConnector(hotelId);
  if (connectsWithKey(connector)) fail(`/admin/hotels/${hotel.id}`, "Paste the key from the booking system instead.");
  const url = await startConnecting(db, connector, {
    hotelId: hotel.id,
    returnUrl: await connectReturnUrl(hotel.bookingSystem),
  });
  redirect(url);
}

// Connects the hotel with the key it pasted from its booking system.
export async function connectWithKeyAction(hotelId: string, formData: FormData) {
  const back = `/admin/hotels/${hotelId}`;
  const { db, hotel, connector } = await hotelConnector(hotelId);
  if (!connectsWithKey(connector)) fail(back, "This booking system connects on its own page. Click Connect.");
  const values = Object.fromEntries(connector.key.fields.map(({ name }) => [name, String(formData.get(name) ?? "")]));
  const webhookUrl = await hotelWebhookUrl(hotel.bookingSystem, hotel.id);
  await attempt(back, () => connectWithKey(db, hotel.bookingSystem, connector, { hotelId: hotel.id, values, webhookUrl }));
  await sendCodesOrFail(back, db, connector, hotel.id);
  redirect(back);
}

export async function disconnectAction(hotelId: string) {
  const back = `/admin/hotels/${hotelId}`;
  const { db, connector } = await hotelConnector(hotelId);
  await attempt(back, () => disconnectHotel(db, connector, hotelId));
  redirect(back);
}

export async function catchUpAction(hotelId: string) {
  const back = `/admin/hotels/${hotelId}`;
  const { db, connector } = await hotelConnector(hotelId);
  await attempt(back, () => catchUp(db, connector, hotelId));
  redirect(back);
}

export async function sendCodesAction(hotelId: string) {
  const back = `/admin/hotels/${hotelId}`;
  const { db, connector } = await hotelConnector(hotelId);
  await sendCodesOrFail(back, db, connector, hotelId);
  redirect(back);
}

export async function turnOnEmailCopiesAction(hotelId: string) {
  const back = `/admin/hotels/${hotelId}`;
  const db = await getDb();
  await attempt(back, () => turnOnEmailCopies(db, hotelId));
  redirect(back);
}

export async function turnOffEmailCopiesAction(hotelId: string) {
  const back = `/admin/hotels/${hotelId}`;
  const db = await getDb();
  await attempt(back, () => turnOffEmailCopies(db, hotelId));
  redirect(back);
}

// Fetches every hotel's new emails and reads them, like `npm run fetch-emails`.
export async function fetchEmailsAction(hotelId: string) {
  const back = `/admin/hotels/${hotelId}`;
  const mailbox = mailboxFromEnv();
  if (!mailbox) fail(back, "Email copies aren't set up on this server. Their settings are in .env.example.");
  const db = await getDb();
  await attempt(back, () => fetchEmails(db, mailbox, readerFromEnv()));
  redirect(back);
}

export async function markEmailCheckedAction(hotelId: string, emailId: string) {
  const back = `/admin/hotels/${hotelId}`;
  const db = await getDb();
  await attempt(back, () => markEmailChecked(db, hotelId, emailId));
  redirect(back);
}

// The hotel, and the connector for its booking system.
async function hotelConnector(hotelId: string) {
  const db = await getDb();
  const hotel = await getHotel(db, hotelId);
  if (!hotel) fail("/admin/hotels", "That hotel doesn't exist.");
  const connector = connectorFor(hotel.bookingSystem);
  if (!connector) fail(`/admin/hotels/${hotel.id}`, "This hotel's booking system isn't set up on this server.");
  return { db, hotel, connector };
}

// Makes the hotel's codes in its booking system, if it's connected.
async function sendCodesOrFail(back: string, db: Db, connector: Connector, hotelId: string) {
  const problems = await sendCodes(db, connector, hotelId);
  if (problems.length > 0) fail(back, problems.join(" "));
}

// A text field that `read` turns into a value, or into null when it's wrong.
function field<T>(read: (value: string) => T | null, error: string) {
  return z.string().transform((value, context) => {
    const result = read(value);
    if (result === null) {
      context.issues.push({ code: "custom", message: error, input: value });
      return z.NEVER;
    }
    return result;
  });
}

function readCommission(value: string): number | null {
  const bps = parsePercentToBps(value);
  return bps !== null && bps >= 1 && bps <= 10000 ? bps : null;
}

function readShare(value: string): number | null {
  const bps = parsePercentToBps(value);
  return bps !== null && bps <= 10000 ? bps : null;
}

function parse<T>(schema: z.ZodType<T>, formData: FormData, back: string): T {
  const result = schema.safeParse(Object.fromEntries(formData));
  if (!result.success) fail(back, result.error.issues[0]?.message ?? "Check the form.");
  return result.data;
}

function fail(back: string, message: string): never {
  redirect(`${back}?error=${encodeURIComponent(message)}`);
}

async function attempt<T>(back: string, run: () => Promise<T>, duplicateMessage?: string): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof InputError || error instanceof BookingSystemError || error instanceof MailboxError) {
      fail(back, error.message);
    }
    if (duplicateMessage && isUniqueViolation(error)) fail(back, duplicateMessage);
    throw error;
  }
}
