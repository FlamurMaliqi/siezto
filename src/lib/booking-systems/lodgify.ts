import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { parseAmountToCents } from "@/lib/money";
import { BookingSystemError, type BookingUpdate, type KeyConnector, type Session } from "./connector";

// Everything Creator Links knows about Lodgify, from its own documentation
// (docs/research/lodgify.md). The hotel pastes its API key once. Lodgify's
// webhooks then say which promotion code each booking used. Its API can't
// make codes, so the hotel makes each creator's code in Lodgify by hand.

export type LodgifySettings = {
  // Lodgify's API address, https://api.lodgify.com.
  apiUrl: string;
  // Tests swap these for the pretend Lodgify and a clock of their own.
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
};

export const lodgify = {
  label: "Lodgify",
  // A Lodgify checkout page, https://checkout.lodgify.com/<website>/<rental id>/reservation,
  // fills in the code from ?promotion=. On any other page the guest types
  // the code in at checkout.
  bookingLink(bookingPageUrl: string, code: string | null): string {
    if (!code || !URL.canParse(bookingPageUrl)) return bookingPageUrl;
    const url = new URL(bookingPageUrl);
    if (url.hostname !== "checkout.lodgify.com") return bookingPageUrl;
    url.searchParams.set("promotion", code);
    return url.toString();
  },
  // Lodgify needs no settings here: each hotel brings its own key.
  connector(): KeyConnector {
    return createLodgifyConnector({ apiUrl: process.env.LODGIFY_API_URL || "https://api.lodgify.com" });
  },
};

// Lodgify's booking events. Each one needs its own address.
const bookingEvents = [
  "booking_new_any_status",
  "booking_change",
  "booking_status_change_booked",
  "booking_status_change_tentative",
  "booking_status_change_open",
  "booking_status_change_declined",
] as const;
const bookingEventNames = new Set<string>(bookingEvents);
const pageSize = 50;

// The key, and Lodgify's id and secret for each webhook Creator Links made.
const credentialsSchema = z.object({
  apiKey: z.string(),
  webhooks: z.array(z.object({ id: z.string(), secret: z.string() })),
});
type Credentials = z.infer<typeof credentialsSchema>;

const propertiesPage = z.object({
  items: z.array(z.object({ id: z.number().int(), name: z.string().nullish() })).nullish(),
});
const webhookList = z.array(z.object({ id: z.string(), url: z.string().nullish() }));
const subscribed = z.object({ id: z.string(), secret: z.string() });

// The webhook's message. Creator Links only takes the booking's id and code
// from it, and reads the rest from the booking itself.
const messageSchema = z.object({
  action: z.string(),
  booking: z
    .object({ id: z.number().int(), type: z.string().nullish(), promotion_code: z.string().nullish() })
    .nullish(),
});

// The docs don't show how v2 writes amounts, so a number, a text like
// "420.50" and { amount } all count.
const money = z
  .union([z.number(), z.string(), z.object({ amount: z.union([z.number(), z.string()]) })])
  .transform((value, context) => {
    const raw = typeof value === "object" ? value.amount : value;
    const cents = typeof raw === "number" ? Math.round(raw * 100) : parseAmountToCents(raw);
    if (cents === null || !Number.isFinite(cents)) {
      context.issues.push({ code: "custom", message: "Not an amount", input: value });
      return z.NEVER;
    }
    return cents;
  });
const day = z.string().transform((value) => value.slice(0, 10)).pipe(z.iso.date());

const bookingSchema = z.object({
  id: z.number().int(),
  arrival: day,
  departure: day,
  status: z.string(),
  canceled_at: z.string().nullish(),
  is_deleted: z.boolean().nullish(),
  currency_code: z.string().regex(/^[A-Z]{3}$/),
  total_amount: money,
  subtotals: z
    .object({ fees: money.nullish(), taxes: money.nullish(), addons: money.nullish() })
    .nullish(),
});
type LodgifyBooking = z.infer<typeof bookingSchema>;
const bookingsPage = z.object({ items: z.array(bookingSchema) });

export function createLodgifyConnector(settings: LodgifySettings): KeyConnector {
  const send = settings.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  const now = settings.now ?? Date.now;
  const apiUrl = settings.apiUrl.replace(/\/+$/, "");

  async function call(apiKey: string, method: string, path: string, body?: object): Promise<Response> {
    try {
      return await send(`${apiUrl}${path}`, {
        method,
        headers: {
          "x-apikey": apiKey,
          accept: "application/json",
          ...(body && { "content-type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      });
    } catch {
      throw new BookingSystemError("Couldn't reach Lodgify. Try again in a moment.");
    }
  }

  // A webhook Lodgify doesn't have anymore, or a key it stopped, counts as removed.
  async function unsubscribe(apiKey: string, id: string) {
    const response = await call(apiKey, "DELETE", "/webhooks/v1/unsubscribe", { id });
    if (!response.ok && ![401, 403, 404].includes(response.status)) throw await problem(response);
  }

  async function fetchBooking(apiKey: string, id: number): Promise<LodgifyBooking | null> {
    const response = await call(apiKey, "GET", `/v2/reservations/bookings/${id}`);
    if (response.status === 404) return null;
    if (!response.ok) throw await problem(response);
    return read(bookingSchema, await response.json());
  }

  return {
    key: {
      instructions: "In Lodgify, open Settings, then Public API, and copy the API key.",
      fields: [{ name: "apiKey", label: "API key" }],
    },

    async connectWithKey({ values, webhookUrl }) {
      const apiKey = values.apiKey ?? "";
      // The one call that checks the key: the account's rentals.
      const response = await call(apiKey, "GET", `/v2/properties?size=${pageSize}`);
      if (response.status === 401 || response.status === 403) {
        throw new BookingSystemError("Lodgify didn't accept this API key. Copy it again from Settings, then Public API.");
      }
      if (!response.ok) throw await problem(response);
      const properties = (read(propertiesPage, await response.json()).items ?? []).toSorted((a, b) => a.id - b.id);
      const [first] = properties;
      if (!first) throw new BookingSystemError("This Lodgify account has no rentals yet. Add one in Lodgify first.");

      // Webhooks left from an earlier connection would keep these addresses taken.
      const listed = await call(apiKey, "GET", "/webhooks/v1/list");
      if (!listed.ok) throw await problem(listed);
      for (const webhook of read(webhookList, await listed.json())) {
        if (webhook.url?.split("?")[0] === webhookUrl) await unsubscribe(apiKey, webhook.id);
      }

      const webhooks: Credentials["webhooks"] = [];
      try {
        for (const event of bookingEvents) {
          const url = new URL(webhookUrl);
          url.searchParams.set("event", event);
          const answer = await call(apiKey, "POST", "/webhooks/v1/subscribe", { target_url: url.toString(), event });
          if (!answer.ok) throw await problem(answer);
          webhooks.push(read(subscribed, await answer.json()));
        }
      } catch (error) {
        // Takes back the webhooks made so far, so connecting again starts clean.
        for (const webhook of webhooks) await unsubscribe(apiKey, webhook.id).catch(() => {});
        throw error;
      }

      const firstName = first.name || `Rental ${first.id}`;
      return {
        // Lodgify's API has no account id, so the account's oldest rental stands for it.
        hotel: {
          externalHotelId: String(first.id),
          name: properties.length === 1 ? firstName : `${firstName} and ${properties.length - 1} more`,
          bookingPageUrl: null,
        },
        credentials: JSON.stringify({ apiKey, webhooks } satisfies Credentials),
      };
    },

    async disconnect(session) {
      const { apiKey, webhooks } = credentialsOf(session);
      for (const webhook of webhooks) await unsubscribe(apiKey, webhook.id);
    },

    async readEvent(request, session) {
      // Lodgify only sends to a hotel's own address.
      if (!session) return null;
      const { apiKey, webhooks } = credentialsOf(session);
      const body = await request.text();
      if (!signedByLodgify(request.headers.get("ms-signature"), body, webhooks)) return null;
      const message = read(messageSchema, parseJson(body));
      const { booking } = message;
      if (!bookingEventNames.has(message.action) || !booking || (booking.type && booking.type !== "Booking")) {
        return { type: "other" };
      }

      // The message has no version and may arrive late or twice, so the
      // booking is read as it is now, and the time of reading orders it.
      const fetchedAt = now();
      const current = await fetchBooking(apiKey, booking.id);
      const update = current && toUpdate(current, fetchedAt, booking.promotion_code || undefined);
      if (!update) return { type: "other" };
      return { type: "booking", eventId: `${booking.id}@${fetchedAt}`, booking: update };
    },

    async bookingsChangedSince(session, since) {
      const { apiKey } = credentialsOf(session);
      const updates: BookingUpdate[] = [];
      // A limit, in case Lodgify never stops answering with another page.
      for (let page = 1; page <= 1000; page++) {
        const query = new URLSearchParams({
          updatedSince: since.toISOString(),
          page: String(page),
          size: String(pageSize),
          stayFilter: "All",
          trash: "All",
        });
        const fetchedAt = now();
        const response = await call(apiKey, "GET", `/v2/reservations/bookings?${query}`);
        if (!response.ok) throw await problem(response);
        const { items } = read(bookingsPage, await response.json());
        // Lodgify's list doesn't say which code a booking used, so this
        // updates the bookings Creator Links already has, and only those.
        for (const item of items) {
          const update = toUpdate(item, fetchedAt, undefined);
          if (update) updates.push(update);
        }
        if (items.length < pageSize) return updates;
      }
      throw new BookingSystemError("Lodgify kept sending more bookings. Try again later.");
    },
  };
}

// A Lodgify booking in Creator Links' terms, or null while it isn't one yet.
// Only Booked counts. Open and Tentative aren't bookings yet, so they're
// skipped; Declined, cancelled and trashed ones count as cancelled. Lodgify
// has no no-show; the hotel's monthly check covers those.
function toUpdate(booking: LodgifyBooking, fetchedAt: number, code: string | undefined): BookingUpdate | null {
  const cancelled = booking.status === "Declined" || Boolean(booking.canceled_at) || booking.is_deleted === true;
  if (!cancelled && booking.status !== "Booked") return null;
  const amountCents = Math.max(0, booking.total_amount);
  // The commission is on the room price: everything but fees, taxes and add-ons.
  const { fees, taxes, addons } = booking.subtotals ?? {};
  const extrasCents = Math.min(amountCents, Math.max(0, (fees ?? 0) + (taxes ?? 0) + (addons ?? 0)));
  return {
    bookingId: String(booking.id),
    reference: String(booking.id),
    version: Math.floor(fetchedAt / 1000),
    status: cancelled ? "cancelled" : "confirmed",
    ...(code !== undefined && { code }),
    checkIn: booking.arrival,
    checkOut: booking.departure,
    currency: booking.currency_code,
    amountCents,
    extrasCents,
  };
}

// Lodgify signs each message: ms-signature is "sha256=<HMAC-SHA256 of the
// body>", in capital letters, with the secret of the webhook it came through.
function signedByLodgify(header: string | null, body: string, webhooks: Credentials["webhooks"]): boolean {
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header?.trim() ?? "");
  if (!match) return false;
  const given = Buffer.from(match[1], "hex");
  return webhooks.some(({ secret }) => timingSafeEqual(createHmac("sha256", secret).update(body).digest(), given));
}

function credentialsOf(session: Session): Credentials {
  return read(credentialsSchema, parseJson(session.credentials));
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BookingSystemError("Lodgify sent an answer Creator Links doesn't understand.");
  return result.data;
}

// Turns a refusal from Lodgify into a message for the admin.
async function problem(response: Response): Promise<BookingSystemError> {
  if (response.status === 401 || response.status === 403) {
    return new BookingSystemError("Lodgify refused this hotel's API key. Disconnect, then paste the new key.");
  }
  if (response.status === 429) return new BookingSystemError("Lodgify is busy. Try again in a minute.");
  const answer = (await response.json().catch(() => null)) as { message?: string; detail?: string; title?: string } | null;
  const message = answer?.message ?? answer?.detail ?? answer?.title;
  return new BookingSystemError(`Lodgify answered ${response.status}${message ? `: ${message}` : ""}.`);
}
