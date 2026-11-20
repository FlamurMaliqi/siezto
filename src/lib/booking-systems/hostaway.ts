import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { BookingStatus } from "@/db/schema";
import { BookingSystemError, type BookingUpdate, type KeyConnector, type Session } from "./connector";

// Everything Creator Links knows about Hostaway. The facts behind it, with
// sources, are in docs/research/hostaway.md. The owner pastes an account ID
// and an API key. Hostaway can't make codes through its API, so the owner
// makes each code there by hand; Hostaway's list of reservation coupons says
// which booking used which code.

export type HostawaySettings = {
  // Hostaway's API address, https://api.hostaway.com.
  apiUrl: string;
  // Tests swap these for the pretend Hostaway and a clock of their own.
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
};

export const hostaway = {
  label: "Hostaway",
  // Hostaway's booking page has no place for a code in its address: the
  // guest types it at checkout.
  bookingLink(bookingPageUrl: string): string {
    return bookingPageUrl;
  },
  connector(): KeyConnector {
    return createHostawayConnector({ apiUrl: "https://api.hostaway.com" });
  },
};

// A new token works only after a second.
const newTokenDelayMs = 1000;
// Catching up looks at bookings that ended up to this long before.
const catchUpCheckOutsMs = 30 * 24 * 60 * 60 * 1000;
const pageSize = 100;
// A limit, in case Hostaway never stops answering with another page.
const maxPages = 1000;

// Hostaway is moving its IDs from numbers to text, so both are taken, as text.
const id = z.union([z.string().min(1), z.number().int()]).transform(String);
const amount = z.coerce.number().finite();

const credentialsSchema = z.object({
  accountId: z.string(),
  apiKey: z.string(),
  token: z.string(),
  webhookId: z.string(),
  login: z.string(),
  password: z.string(),
});
type Credentials = z.infer<typeof credentialsSchema>;

const tokenAnswer = z.object({ access_token: z.string().min(1) });
const webhookAnswer = z.object({ result: z.object({ id }) });

const reservationSchema = z.object({
  id,
  status: z.string(),
  arrivalDate: z.iso.date(),
  departureDate: z.iso.date(),
  currency: z
    .string()
    .regex(/^[A-Za-z]{3}$/)
    .transform((code) => code.toUpperCase()),
  totalPrice: amount.nullish(),
  cleaningFee: amount.nullish(),
  taxAmount: amount.nullish(),
});
type Reservation = z.infer<typeof reservationSchema>;

// Links a coupon to the booking that used it. reservationId is 0 for a price
// quote that never became a booking.
const reservationCouponSchema = z.object({
  reservationId: id.nullish(),
  couponName: z.string(),
  // The room price after the coupon.
  couponPrice: amount.nullish(),
});
type ReservationCoupon = z.infer<typeof reservationCouponSchema>;

const listAnswer = <T extends z.ZodType>(item: T) =>
  z.object({ result: z.array(item), count: z.number().int().nullish() });

// Hostaway's docs don't show a webhook's body. Each one names its event, and
// the reservation is in `data`, or its id in `objectId`.
const webhookBody = z.object({
  event: z.string().nullish(),
  object: z.string().nullish(),
  objectId: id.nullish(),
  data: z.object({ id: id.nullish() }).nullish(),
});

// Statuses of a booking that's on. A request, an inquiry or a booking still
// waiting for payment isn't a booking yet, so it's left out until it is.
const onStatuses = new Set(["new", "modified"]);
const offStatuses = new Set([
  "cancelled",
  "declined",
  "expired",
  "inquiryDenied",
  "inquiryTimedout",
  "inquiryNotPossible",
  "unknown",
]);

export function createHostawayConnector(settings: HostawaySettings): KeyConnector {
  const send = settings.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  const now = settings.now ?? Date.now;
  const wait = settings.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const apiUrl = settings.apiUrl.replace(/\/+$/, "");

  async function request(path: string, init: RequestInit): Promise<Response> {
    try {
      return await send(`${apiUrl}/v1${path}`, init);
    } catch {
      throw new BookingSystemError("Couldn't reach Hostaway. Try again in a moment.");
    }
  }

  // Turns the account ID and API key into an access token, ready to use.
  async function newToken(accountId: string, apiKey: string): Promise<string> {
    const response = await request("/accessTokens", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "cache-control": "no-cache" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: accountId,
        client_secret: apiKey,
        scope: "general",
      }).toString(),
    });
    if (response.status >= 400 && response.status < 500 && response.status !== 429) throw new KeyRefused();
    if (!response.ok) throw await problem(response);
    const token = read(tokenAnswer, await response.json()).access_token;
    await wait(newTokenDelayMs);
    return token;
  }

  // A call for the session's account. Hostaway answers 403 to a token it
  // stopped; a new one is made from the key, kept, and the call made again.
  async function api(session: Session, method: string, path: string, body?: object): Promise<Response> {
    const call = (token: string) =>
      request(path, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          "cache-control": "no-cache",
          ...(body && { "content-type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      });
    const credentials = readCredentials(session);
    const response = await call(credentials.token);
    if (response.status !== 403) return response;
    const token = await newToken(credentials.accountId, credentials.apiKey);
    await session.save(JSON.stringify({ ...credentials, token }));
    return call(token);
  }

  async function get<T>(session: Session, path: string, schema: z.ZodType<T>): Promise<T> {
    const response = await api(session, "GET", path);
    if (!response.ok) throw await problem(response);
    return read(schema, await response.json());
  }

  // Every coupon used on a booking. The docs show no filter, so it's all of them.
  async function reservationCoupons(session: Session): Promise<Map<string, ReservationCoupon>> {
    const byReservation = new Map<string, ReservationCoupon>();
    let seen = 0;
    for (let page = 0; page < maxPages; page++) {
      const query = new URLSearchParams({ limit: String(pageSize), offset: String(seen) });
      const answer = await get(session, `/reservationCoupons?${query}`, listAnswer(reservationCouponSchema));
      for (const coupon of answer.result) {
        if (coupon.reservationId && coupon.reservationId !== "0") byReservation.set(coupon.reservationId, coupon);
      }
      seen += answer.result.length;
      if (answer.result.length === 0 || answer.count == null || seen >= answer.count) return byReservation;
    }
    throw tooManyPages();
  }

  // The booking in Creator Links' terms, or null while it isn't a booking yet.
  // The code is left out when Hostaway's list doesn't link one to it: a
  // coupon can't come off a booking in Hostaway, so a missing one says nothing.
  function bookingUpdate(reservation: Reservation, coupon: ReservationCoupon | undefined): BookingUpdate | null {
    const status = bookingStatus(reservation);
    if (!status) return null;
    const amountCents = toCents(reservation.totalPrice ?? 0);
    // The commission is on the room price after the code: Hostaway's coupon
    // says it. Without it, the room is what's left after cleaning and taxes.
    const roomCents =
      coupon?.couponPrice != null
        ? toCents(coupon.couponPrice)
        : amountCents - toCents(reservation.cleaningFee ?? 0) - toCents(reservation.taxAmount ?? 0);
    const room = Math.min(Math.max(roomCents, 0), amountCents);
    return {
      bookingId: reservation.id,
      reference: reservation.id,
      // Each update is read fresh from Hostaway, so a later read is newer.
      version: Math.floor(now() / 1000),
      status,
      ...(coupon && { code: coupon.couponName }),
      checkIn: reservation.arrivalDate,
      checkOut: reservation.departureDate,
      currency: reservation.currency,
      amountCents,
      extrasCents: amountCents - room,
    };
  }

  return {
    key: {
      instructions:
        "In Hostaway, go to Settings > Hostaway API and click Create. Pick “Hostaway Public API” as the partner, then copy the account ID and the API key.",
      fields: [
        { name: "accountId", label: "Hostaway account ID" },
        { name: "apiKey", label: "Hostaway API key" },
      ],
    },

    async connectWithKey({ values, webhookUrl }) {
      const accountId = values.accountId;
      const apiKey = values.apiKey;
      const token = await newToken(accountId, apiKey);
      // Hostaway sends these back with each webhook, so Creator Links knows it's Hostaway.
      const login = randomBytes(12).toString("base64url");
      const password = randomBytes(24).toString("base64url");
      const response = await request("/webhooks/unifiedWebhooks", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "cache-control": "no-cache" },
        body: JSON.stringify({ isEnabled: 1, url: webhookUrl, login, password, alertingEmailAddress: null }),
      });
      if (!response.ok) throw await problem(response);
      const webhookId = read(webhookAnswer, await response.json()).result.id;
      const credentials: Credentials = { accountId, apiKey, token, webhookId, login, password };
      return {
        hotel: { externalHotelId: accountId, name: `Hostaway account ${accountId}`, bookingPageUrl: null },
        credentials: JSON.stringify(credentials),
      };
    },

    async disconnect(session) {
      const { webhookId } = readCredentials(session);
      let response: Response;
      try {
        response = await api(session, "DELETE", `/webhooks/unifiedWebhooks/${encodeURIComponent(webhookId)}`);
      } catch (error) {
        // The owner deleted the key in Hostaway: Creator Links can't do anything there anymore.
        if (error instanceof KeyRefused) return;
        throw error;
      }
      // A webhook Hostaway doesn't have anymore counts as deleted.
      if (!response.ok && response.status !== 404) throw await problem(response);
      const { token } = readCredentials(session);
      const revoked = await request(`/accessTokens?${new URLSearchParams({ token })}`, {
        method: "DELETE",
        headers: { "content-type": "application/x-www-form-urlencoded" },
      });
      // A token Hostaway already stopped counts as revoked.
      if (!revoked.ok && revoked.status !== 401 && revoked.status !== 403 && revoked.status !== 404) {
        throw await problem(revoked);
      }
    },

    async readEvent(request, session) {
      // Hostaway only sends to the hotel's own address, which comes with its session.
      if (!session) return null;
      const { login, password } = readCredentials(session);
      if (!sameText(request.headers.get("authorization") ?? "", basicAuth(login, password))) return null;

      const body = webhookBody.safeParse(await request.json().catch(() => null));
      if (!body.success) return { type: "other" };
      const { event, object, objectId, data } = body.data;
      const isReservation = event?.startsWith("reservation.") || object === "reservation";
      const reservationId = data?.id ?? objectId;
      if (!isReservation || !reservationId) return { type: "other" };

      // The webhook is only a nudge: the booking and its code are read fresh.
      const { result: reservation } = await get(
        session,
        `/reservations/${encodeURIComponent(reservationId)}`,
        z.object({ result: reservationSchema }),
      );
      if (!bookingStatus(reservation)) return { type: "other" };
      const coupons = await reservationCoupons(session);
      const booking = bookingUpdate(reservation, coupons.get(reservation.id));
      if (!booking) return { type: "other" };
      return { type: "booking", eventId: `reservation-${booking.bookingId}-${booking.version}`, booking };
    },

    async bookingsChangedSince(session, since) {
      const coupons = await reservationCoupons(session);
      if (coupons.size === 0) return [];
      // Hostaway's bookings don't say when they last changed, so this reads
      // every booking that ends after a while before `since`, and keeps the
      // ones that used a code.
      const departureStartDate = new Date(since.getTime() - catchUpCheckOutsMs).toISOString().slice(0, 10);
      const updates: BookingUpdate[] = [];
      let afterId: string | undefined;
      for (let page = 0; page < maxPages; page++) {
        const query = new URLSearchParams({
          departureStartDate,
          limit: String(pageSize),
          ...(afterId && { afterId }),
        });
        const answer = await get(session, `/reservations?${query}`, listAnswer(reservationSchema));
        for (const reservation of answer.result) {
          const coupon = coupons.get(reservation.id);
          const update = coupon && bookingUpdate(reservation, coupon);
          if (update) updates.push(update);
        }
        if (answer.result.length === 0) return updates;
        afterId = answer.result[answer.result.length - 1].id;
      }
      throw tooManyPages();
    },
  };
}

// What a Hostaway booking counts as, or null while it isn't a booking yet.
function bookingStatus(reservation: Reservation): BookingStatus | null {
  if (reservation.departureDate <= reservation.arrivalDate) return null;
  if (onStatuses.has(reservation.status)) return "confirmed";
  if (offStatuses.has(reservation.status)) return "cancelled";
  return null;
}

// Hostaway refused the account ID and API key.
class KeyRefused extends BookingSystemError {
  constructor() {
    super("Hostaway refused this account ID and API key. Check both, or make a new key in Hostaway: Settings > Hostaway API.");
  }
}

function readCredentials(session: Session): Credentials {
  return read(credentialsSchema, JSON.parse(session.credentials));
}

function basicAuth(login: string, password: string): string {
  return `Basic ${Buffer.from(`${login}:${password}`).toString("base64")}`;
}

function sameText(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function toCents(value: number): number {
  return Math.round(value * 100);
}

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BookingSystemError("Hostaway sent an answer Creator Links doesn't understand.");
  return result.data;
}

function tooManyPages(): BookingSystemError {
  return new BookingSystemError("Hostaway kept sending more pages. Try again later.");
}

// Turns a refusal from Hostaway into a message for the admin.
async function problem(response: Response): Promise<BookingSystemError> {
  if (response.status === 401 || response.status === 403) {
    return new BookingSystemError("Hostaway refused Creator Links' key. Make a new key in Hostaway and connect again.");
  }
  if (response.status === 429) return new BookingSystemError("Hostaway is busy. Try again in a minute.");
  const answer = (await response.json().catch(() => null)) as { result?: unknown; message?: unknown } | null;
  const message = typeof answer?.result === "string" ? answer.result : typeof answer?.message === "string" ? answer.message : "";
  return new BookingSystemError(`Hostaway answered ${response.status}${message ? `: ${message}` : ""}.`);
}
