import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { BookingStatus } from "@/db/schema";
import { BookingSystemError, type BookingUpdate, type KeyConnector, type Session } from "./connector";
import { other } from "./other";

// Everything Creator Links knows about Guesty. The facts and their sources
// are in docs/research/guesty.md. The hotel pastes a client ID and secret
// from its Guesty account. Guesty can't take codes from Creator Links, so the
// hotel makes each creator's coupon there by hand; Guesty reports the
// bookings that use them.

export type GuestySettings = {
  // Guesty's API. Tests swap it, fetch and the clock for the pretend Guesty's.
  apiUrl?: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
};

export const guesty = {
  label: "Guesty",
  // Guesty's booking site has no documented place for a code in its address,
  // so the guest types it in. A hotel's own website may have one: then its
  // address has {code} in it, as for any other booking system.
  bookingLink: other.bookingLink,
  // Each hotel pastes its own key, so this server needs no settings.
  connector: (): KeyConnector => createGuestyConnector(),
};

// The bookings Guesty tells Creator Links about. A cancellation is an update.
const bookingEvents = ["reservation.created.v2", "reservation.updated.v2"];
// Tokens last 24 hours, and Guesty gives only 5 a day per client ID, so each
// one is kept and used until a few minutes before it runs out.
const renewEarlyMs = 5 * 60 * 1000;
// A signed message older than this is refused, so a copied one can't be sent again later.
const signatureMaxAgeSeconds = 5 * 60;
// Guesty's statuses, in Creator Links' terms. Inquiries, requests not yet
// accepted and blocked dates aren't bookings yet, so they're left out.
const statuses = new Map<string, BookingStatus>([
  ["confirmed", "confirmed"],
  ["alteration", "confirmed"],
  ["checked_in", "confirmed"],
  ["checked_out", "checked_out"],
  ["completed", "checked_out"],
  ["canceled", "cancelled"],
  ["declined", "cancelled"],
  ["expired", "cancelled"],
]);
// Guesty's searches give at most 100 bookings at a time.
const pageSize = 100;
// The version is Guesty's time of the last change, counted in quarter
// seconds since 2026, so it fits the version column (32 bits) until 2043.
const versionStartMs = Date.UTC(2026, 0, 1);

const credentialsSchema = z.object({
  clientId: z.string(),
  clientSecret: z.string(),
  accessToken: z.string(),
  expiresAt: z.number(),
  webhookId: z.string(),
  webhookSecret: z.string(),
});
type Credentials = z.infer<typeof credentialsSchema>;

const tokenAnswer = z.object({ access_token: z.string().min(1), expires_in: z.number() });
const accountAnswer = z.union([
  z.object({ id: z.string().min(1), name: z.string() }),
  z.object({ _id: z.string().min(1), name: z.string() }).transform(({ _id, name }) => ({ id: _id, name })),
]);
const webhookSchema = z.object({ _id: z.string().min(1), url: z.string() });
// The docs don't show the secret's field name. Svix secrets start with whsec_.
const secretAnswer = z.union([z.string(), z.record(z.string(), z.unknown())]).transform((answer) => {
  if (typeof answer === "string") return answer;
  const secret =
    answer.secret ?? Object.values(answer).find((value) => typeof value === "string" && value.startsWith("whsec_"));
  return typeof secret === "string" ? secret : "";
});

const reservationSchema = z.object({
  reservationId: z.string().min(1),
  confirmationCode: z.string().min(1),
  status: z.string(),
  checkInDateLocalized: z.iso.date(),
  checkOutDateLocalized: z.iso.date(),
  lastUpdatedAt: z.iso.datetime({ offset: true }),
  guestStay: z.object({ status: z.string().nullish() }).nullish(),
});
type Reservation = z.infer<typeof reservationSchema>;
const searchAnswer = z.object({
  results: z.array(z.unknown()),
  pagination: z.object({ hasMore: z.boolean() }).optional(),
});
const reportSchema = z.object({
  confirmationCode: z.string(),
  money: z.object({ coupon: z.object({ code: z.string().nullish() }).nullish() }).nullish(),
});
const folioSchema = z.object({
  reservationId: z.string(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  // Guesty gives money as numbers in the currency's units, like 412.5.
  subTotalPrice: z.number().nullish(),
  accommodationFareNet: z.number().nullish(),
});
const folioAnswer = z.object({ results: z.array(folioSchema) });
const messageSchema = z.object({
  event: z.string(),
  data: z.object({ reservationId: z.string().min(1) }).optional(),
  meta: z.object({ eventId: z.string().min(1) }).partial().optional(),
});

export function createGuestyConnector(settings: GuestySettings = {}): KeyConnector {
  const send = settings.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  const now = settings.now ?? Date.now;
  const apiUrl = (settings.apiUrl ?? "https://open-api.guesty.com").replace(/\/+$/, "");

  async function request(path: string, init: RequestInit): Promise<Response> {
    try {
      return await send(`${apiUrl}${path}`, init);
    } catch {
      throw new BookingSystemError("Couldn't reach Guesty. Try again in a moment.");
    }
  }

  async function newToken(clientId: string, clientSecret: string) {
    const response = await request("/oauth2/token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        scope: "open-api",
        client_id: clientId,
        client_secret: clientSecret,
      }).toString(),
    });
    if (response.status === 429) {
      throw new BookingSystemError(
        "Guesty gives each client ID only 5 logins a day, and they're used up. Try again tomorrow, or make a new client ID in Guesty.",
      );
    }
    if (response.status === 400 || response.status === 401 || response.status === 403) throw new Refused();
    if (!response.ok) throw await problem(response);
    const answer = read(tokenAnswer, await response.json());
    return { accessToken: answer.access_token, expiresAt: now() + answer.expires_in * 1000 };
  }

  async function accessToken(session: Session, renew: boolean): Promise<string> {
    const credentials = readCredentials(session);
    if (!renew && credentials.expiresAt - renewEarlyMs > now()) return credentials.accessToken;
    const token = await newToken(credentials.clientId, credentials.clientSecret);
    await session.save(JSON.stringify({ ...credentials, ...token } satisfies Credentials));
    return token.accessToken;
  }

  // A call to Guesty's API for the session's account.
  async function api(session: Session, method: string, path: string, body?: object): Promise<Response> {
    const call = async (renew: boolean) =>
      request(path, {
        method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${await accessToken(session, renew)}`,
          ...(body && { "content-type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      });
    const response = await call(false);
    // A token Guesty stopped before it ran out gets renewed once.
    return response.status === 401 ? call(true) : response;
  }

  async function get<T>(session: Session, schema: z.ZodType<T>, path: string, query?: Record<string, string>) {
    const response = await api(session, "GET", query ? `${path}?${new URLSearchParams(query)}` : path);
    if (!response.ok) throw await problem(response);
    return read(schema, await response.json());
  }

  // Reservations from Guesty's search, the newest state of each.
  async function search(session: Session, query: Record<string, string>) {
    const answer = await get(session, searchAnswer, "/v1/reservations-v3/search", { limit: String(pageSize), ...query });
    // A reservation Creator Links can't read is one it can't do anything with.
    const reservations = answer.results.flatMap((result) => {
      const reservation = reservationSchema.safeParse(result);
      return reservation.success ? [reservation.data] : [];
    });
    return { reservations, hasMore: answer.pagination?.hasMore ?? false };
  }

  // Turns Guesty's reservations into booking updates. The search has the
  // status and dates; the code comes from Guesty's reservations report, and
  // the money from the guest folio.
  async function bookingUpdates(session: Session, reservations: Reservation[]): Promise<BookingUpdate[]> {
    const bookings = reservations.flatMap((reservation) => {
      const found = statuses.get(reservation.status);
      if (!found) return [];
      const noShow = found !== "cancelled" && reservation.guestStay?.status === "no_show";
      const status: BookingStatus = noShow ? "no_show" : found;
      return [{ ...reservation, status }];
    });
    if (bookings.length === 0) return [];

    const report = await get(session, searchAnswer, "/v1/reservations-reports/reservations/search", {
      "filter[confirmationCode][in]": bookings.map((booking) => booking.confirmationCode).join(","),
      limit: String(pageSize),
    });
    const codes = new Map<string, string | null>();
    for (const result of report.results) {
      const row = reportSchema.safeParse(result);
      if (row.success) codes.set(row.data.confirmationCode, row.data.money?.coupon?.code || null);
    }

    const folios = await get(session, folioAnswer, "/v1/guest-folio/overview", {
      reservationIds: bookings.map((booking) => booking.reservationId).join(","),
      fields: "currency,subTotalPrice,accommodationFareNet",
    });

    return bookings.map((booking): BookingUpdate => {
      const folio = folios.results.find((result) => result.reservationId === booking.reservationId);
      if (!folio) {
        throw new BookingSystemError(`Guesty has no prices for booking ${booking.confirmationCode} yet. Try again later.`);
      }
      // The commission is on the room price after the coupon; the fees are the extras.
      const amountCents = Math.max(cents(folio.subTotalPrice), 0);
      const roomCents = Math.min(Math.max(cents(folio.accommodationFareNet), 0), amountCents);
      return {
        bookingId: booking.reservationId,
        reference: booking.confirmationCode,
        version: Math.floor((Date.parse(booking.lastUpdatedAt) - versionStartMs) / 250),
        status: booking.status,
        // Left out when the report doesn't have the booking yet.
        ...(codes.has(booking.confirmationCode) && { code: codes.get(booking.confirmationCode) }),
        checkIn: booking.checkInDateLocalized,
        checkOut: booking.checkOutDateLocalized,
        currency: folio.currency,
        amountCents,
        extrasCents: amountCents - roomCents,
      };
    });
  }

  // Guesty sends its messages through Svix: svix-signature holds
  // "v1,<base64 HMAC-SHA256 of "<svix-id>.<svix-timestamp>.<body>">", keyed with
  // the secret after "whsec_".
  // Answers the message's id, or null when Guesty didn't sign it.
  function signedByGuesty(headers: Headers, body: string, secret: string): string | null {
    const id = headers.get("svix-id");
    const time = headers.get("svix-timestamp") ?? "";
    if (!id || !/^\d+$/.test(time) || Math.abs(now() / 1000 - Number(time)) > signatureMaxAgeSeconds) return null;
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const expected = createHmac("sha256", key).update(`${id}.${time}.${body}`).digest();
    const signed = (headers.get("svix-signature") ?? "").split(" ").some((entry) => {
      const [version, value] = entry.split(",");
      const given = Buffer.from(value ?? "", "base64");
      return version === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
    });
    return signed ? id : null;
  }

  return {
    key: {
      instructions:
        "In Guesty, open Integrations → Developer tools → OAuth applications, click New application, name it Creator Links, and copy its client ID and client secret.",
      fields: [
        { name: "clientId", label: "client ID" },
        { name: "clientSecret", label: "client secret" },
      ],
    },

    async connectWithKey({ values, webhookUrl }) {
      // Checked first, because every login counts against Guesty's 5 a day.
      if (new URL(webhookUrl).protocol !== "https:") {
        throw new BookingSystemError(
          "Guesty only sends updates to an https address. Set PUBLIC_BASE_URL to Creator Links' public address, then connect again.",
        );
      }
      const token = await newToken(values.clientId, values.clientSecret).catch((error: unknown) => {
        if (error instanceof Refused) {
          throw new BookingSystemError("Guesty refused this client ID and secret. Copy them again from Guesty.");
        }
        throw error;
      });
      const unsubscribed = { webhookId: "", webhookSecret: "" };
      const session: Session = {
        credentials: JSON.stringify({ clientId: values.clientId, clientSecret: values.clientSecret, ...token, ...unsubscribed }),
        async save(renewed) {
          session.credentials = renewed;
        },
      };

      const account = await get(session, accountAnswer, "/v1/accounts/me");
      // One subscription per address: Guesty warns that two for the same
      // address lose messages, so connecting again reuses the one there.
      const webhooks = await get(session, z.array(z.unknown()), "/v1/webhooks");
      const existing = webhooks.flatMap((webhook) => {
        const parsed = webhookSchema.safeParse(webhook);
        return parsed.success && parsed.data.url === webhookUrl ? [parsed.data] : [];
      })[0];
      const subscription = { url: webhookUrl, events: bookingEvents };
      let webhookId: string;
      if (existing) {
        const response = await api(session, "PUT", `/v1/webhooks/${encodeURIComponent(existing._id)}`, subscription);
        if (!response.ok) throw await problem(response);
        webhookId = existing._id;
      } else {
        const response = await api(session, "POST", "/v1/webhooks", subscription);
        if (!response.ok) throw await problem(response);
        webhookId = read(webhookSchema, await response.json())._id;
      }
      const webhookSecret = await get(session, secretAnswer, "/v1/webhooks-v2/secret", { url: webhookUrl });
      if (!webhookSecret) throw new BookingSystemError("Guesty didn't give the secret for its updates. Try again.");

      return {
        hotel: { externalHotelId: account.id, name: account.name, bookingPageUrl: null },
        credentials: JSON.stringify({ ...readCredentials(session), webhookId, webhookSecret } satisfies Credentials),
      };
    },

    async disconnect(session) {
      const { webhookId } = readCredentials(session);
      try {
        const response = await api(session, "DELETE", `/v1/webhooks/${encodeURIComponent(webhookId)}`);
        if (!response.ok && response.status !== 404) throw await problem(response);
      } catch (error) {
        // The hotel deleted the key in Guesty: there's nothing left to undo
        // there, and Guesty stops sending once the address answers 410.
        if (!(error instanceof Refused)) throw error;
      }
    },

    async readEvent(request, session) {
      if (!session) return null;
      const body = await request.text();
      const messageId = signedByGuesty(request.headers, body, readCredentials(session).webhookSecret);
      if (!messageId) return null;
      const message = messageSchema.safeParse(parseJson(body));
      if (!message.success || !message.data.data || !bookingEvents.includes(message.data.event)) return { type: "other" };

      // The message only says which booking changed. Guesty recommends
      // fetching it, which also gives its code and prices.
      const { reservations } = await search(session, { "filter[reservationId]": message.data.data.reservationId });
      const [booking] = await bookingUpdates(session, reservations);
      if (!booking) return { type: "other" };
      // Failing makes Guesty send the message again in a few seconds, then minutes.
      if (booking.code === undefined) {
        throw new BookingSystemError(`Guesty's report doesn't have booking ${booking.reference} yet.`);
      }
      return { type: "booking", eventId: message.data.meta?.eventId ?? messageId, booking };
    },

    async bookingsChangedSince(session, since) {
      const updates: BookingUpdate[] = [];
      // A limit, in case Guesty never stops answering with another page.
      for (let page = 0; page < 1000; page++) {
        const { reservations, hasMore } = await search(session, {
          "filter[lastUpdatedAt][gte]": since.toISOString(),
          sort: "lastUpdatedAt",
          skip: String(page * pageSize),
        });
        updates.push(...(await bookingUpdates(session, reservations)));
        if (!hasMore) return updates;
      }
      throw new BookingSystemError("Guesty kept sending more bookings. Try again later.");
    },
  };
}

// Guesty no longer accepts the hotel's key.
class Refused extends BookingSystemError {
  constructor() {
    super("Guesty refused the hotel's client ID and secret. Make a new pair in Guesty and connect again.");
  }
}

function readCredentials(session: Session): Credentials {
  return read(credentialsSchema, JSON.parse(session.credentials));
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function cents(amount: number | null | undefined): number {
  return Math.round((amount ?? 0) * 100);
}

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BookingSystemError("Guesty sent an answer Creator Links doesn't understand.");
  return result.data;
}

// Turns a refusal from Guesty into a message for the admin.
async function problem(response: Response): Promise<BookingSystemError> {
  if (response.status === 401 || response.status === 403) return new Refused();
  if (response.status === 429) return new BookingSystemError("Guesty is busy. Try again in a minute.");
  const answer = (await response.json().catch(() => null)) as { message?: unknown; error?: { message?: unknown } } | null;
  const message = answer?.message ?? answer?.error?.message;
  return new BookingSystemError(`Guesty answered ${response.status}${typeof message === "string" ? `: ${message}` : ""}.`);
}
