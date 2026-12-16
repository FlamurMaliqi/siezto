import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { parseAmountToCents } from "@/lib/money";
import {
  type ApprovalConnector,
  BookingSystemError,
  type BookingUpdate,
  type Connector,
  type MakesCodes,
  type Session,
} from "./connector";

// Everything Siezto knows about Vayada. What Vayada accepts and sends
// is in docs/vayada-contract.md.

export type VayadaSettings = {
  // Vayada's API and admin addresses, like https://api.vayada.com.
  apiUrl: string;
  adminUrl: string;
  // Siezto's partner app at Vayada.
  clientId: string;
  clientSecret: string;
  // Without it, connecting and codes still work, but every booking update is refused.
  webhookSecret?: string;
  // Tests swap these for the pretend Vayada and a clock of their own.
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  now?: () => number;
};

export const vayada = {
  label: "Vayada",
  // Vayada's booking page reads promoCode from the link and applies it.
  bookingLink(bookingPageUrl: string, code: string | null): string {
    if (!code) return new URL(bookingPageUrl).origin;
    const url = new URL("/book", bookingPageUrl);
    url.searchParams.set("promoCode", code);
    return url.toString();
  },
  connector(): Connector | null {
    const { VAYADA_API_URL, VAYADA_ADMIN_URL, VAYADA_CLIENT_ID, VAYADA_CLIENT_SECRET, VAYADA_WEBHOOK_SECRET } = process.env;
    if (!VAYADA_API_URL || !VAYADA_ADMIN_URL || !VAYADA_CLIENT_ID || !VAYADA_CLIENT_SECRET) {
      return null;
    }
    return createVayadaConnector({
      apiUrl: VAYADA_API_URL,
      adminUrl: VAYADA_ADMIN_URL,
      clientId: VAYADA_CLIENT_ID,
      clientSecret: VAYADA_CLIENT_SECRET,
      webhookSecret: VAYADA_WEBHOOK_SECRET,
    });
  },
};

// Vayada's highest use limit. Its codes allow one use unless told otherwise.
const unlimitedUses = 2147483647;
// A signed message older than this is refused, so a copied one can't be sent again later.
const signatureMaxAgeSeconds = 5 * 60;
// Access tokens are renewed a little before they run out.
const renewEarlyMs = 60 * 1000;

const credentialsSchema = z.object({ accessToken: z.string(), refreshToken: z.string(), expiresAt: z.number() });
type Credentials = z.infer<typeof credentialsSchema>;

const tokenAnswer = z.object({ access_token: z.string(), refresh_token: z.string(), expires_in: z.number() });
const hotelAnswer = z.object({ hotelId: z.string(), name: z.string(), bookingPageUrl: z.string().nullish() });
const promoCodeAnswer = z.object({ promoCodeId: z.string() });

// Vayada sends money as a decimal string, like "420.00".
const cents = z.string().transform((value, context) => {
  const result = parseAmountToCents(value);
  if (result === null) {
    context.issues.push({ code: "custom", message: "Not an amount", input: value });
    return z.NEVER;
  }
  return result;
});

const bookingSchema = z
  .object({
    bookingId: z.string().min(1),
    reference: z.string().min(1),
    version: z.number().int(),
    status: z.enum(["confirmed", "cancelled", "no_show", "checked_out"]),
    promoCode: z.string().nullable(),
    checkIn: z.iso.date(),
    checkOut: z.iso.date(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    totalAmount: cents,
    extrasAmount: cents,
  })
  .transform(
    (booking): BookingUpdate => ({
      bookingId: booking.bookingId,
      reference: booking.reference,
      version: booking.version,
      status: booking.status,
      code: booking.promoCode,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      currency: booking.currency,
      amountCents: booking.totalAmount,
      extrasCents: booking.extrasAmount,
    }),
  );

const eventSchema = z.object({ id: z.string().min(1), type: z.string(), hotelId: z.string().min(1), booking: z.unknown().optional() });
const bookingEvents = new Set([
  "booking.confirmed",
  "booking.changed",
  "booking.cancelled",
  "booking.no_show",
  "booking.checked_out",
]);
const bookingsPage = z.object({ bookings: z.array(bookingSchema), nextCursor: z.string().nullish() });

export function createVayadaConnector(settings: VayadaSettings): ApprovalConnector & MakesCodes {
  const send = settings.fetch ?? ((url: string, init: RequestInit) => fetch(url, init));
  const now = settings.now ?? Date.now;
  const apiUrl = settings.apiUrl.replace(/\/+$/, "");
  const appLogin = `Basic ${Buffer.from(`${settings.clientId}:${settings.clientSecret}`).toString("base64")}`;

  async function request(path: string, init: RequestInit): Promise<Response> {
    try {
      return await send(`${apiUrl}${path}`, init);
    } catch {
      throw new BookingSystemError("Couldn't reach Vayada. Try again in a moment.");
    }
  }

  // The token and revoke calls, made as Siezto's partner app.
  function oauth(call: "token" | "revoke", form: Record<string, string>): Promise<Response> {
    return request(`/partner/oauth/${call}`, {
      method: "POST",
      headers: { authorization: appLogin, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
    });
  }

  async function newCredentials(form: Record<string, string>): Promise<Credentials> {
    const response = await oauth("token", form);
    if (response.status === 400 || response.status === 401) throw refused();
    if (!response.ok) throw await problem(response);
    const answer = read(tokenAnswer, await response.json());
    return {
      accessToken: answer.access_token,
      refreshToken: answer.refresh_token,
      expiresAt: now() + answer.expires_in * 1000,
    };
  }

  async function accessToken(session: Session, renew: boolean): Promise<string> {
    let credentials = read(credentialsSchema, JSON.parse(session.credentials));
    if (renew || credentials.expiresAt - renewEarlyMs <= now()) {
      // Vayada stops the old refresh token, so the new one is saved right away.
      credentials = await newCredentials({ grant_type: "refresh_token", refresh_token: credentials.refreshToken });
      await session.save(JSON.stringify(credentials));
    }
    return credentials.accessToken;
  }

  // A call to the partner API, for the session's hotel.
  async function api(session: Session, method: string, path: string, body?: object): Promise<Response> {
    const call = async (renew: boolean) =>
      request(`/partner/v1${path}`, {
        method,
        headers: {
          authorization: `Bearer ${await accessToken(session, renew)}`,
          ...(body && { "content-type": "application/json" }),
        },
        body: body && JSON.stringify(body),
      });
    const response = await call(false);
    // A token Vayada stopped before it ran out gets renewed once.
    return response.status === 401 ? call(true) : response;
  }

  // Vayada signs each message: "t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">".
  function signedByVayada(header: string | null, body: string): boolean {
    if (!settings.webhookSecret) return false;
    const fields = (header ?? "").split(",").map((field) => field.trim().split("="));
    const time = fields.find(([name]) => name === "t")?.[1] ?? "";
    if (!/^\d+$/.test(time) || Math.abs(now() / 1000 - Number(time)) > signatureMaxAgeSeconds) return false;
    const expected = createHmac("sha256", settings.webhookSecret).update(`${time}.${body}`).digest();
    return fields.some(
      ([name, value]) =>
        name === "v1" && /^[0-9a-f]{64}$/i.test(value ?? "") && timingSafeEqual(Buffer.from(value, "hex"), expected),
    );
  }

  return {
    approvalUrl({ state, returnUrl }) {
      // PKCE: only whoever holds the verifier can turn the approval into tokens.
      const verifier = randomBytes(32).toString("base64url");
      const url = new URL(`${settings.adminUrl.replace(/\/+$/, "")}/partner/oauth/authorize`);
      url.search = new URLSearchParams({
        response_type: "code",
        client_id: settings.clientId,
        redirect_uri: returnUrl,
        scope: "promo_codes bookings",
        state,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
      }).toString();
      return { url: url.toString(), verifier };
    },

    async finishApproval({ code, verifier, returnUrl }) {
      const credentials = await newCredentials({
        grant_type: "authorization_code",
        code,
        redirect_uri: returnUrl,
        code_verifier: verifier,
      });
      const session: Session = {
        credentials: JSON.stringify(credentials),
        async save(renewed) {
          session.credentials = renewed;
        },
      };
      const response = await api(session, "GET", "/hotel");
      if (!response.ok) throw await problem(response);
      const hotel = read(hotelAnswer, await response.json());
      return {
        hotel: { externalHotelId: hotel.hotelId, name: hotel.name, bookingPageUrl: hotel.bookingPageUrl ?? null },
        credentials: session.credentials,
      };
    },

    async disconnect(session) {
      const { refreshToken } = read(credentialsSchema, JSON.parse(session.credentials));
      const response = await oauth("revoke", { token: refreshToken, token_type_hint: "refresh_token" });
      // A token Vayada already stopped counts as revoked.
      if (!response.ok && response.status !== 400 && response.status !== 401) throw await problem(response);
    },

    async createCode(session, { code, discountPercent, ourId }) {
      const response = await api(session, "POST", "/promo-codes", {
        code,
        discountType: "percentage",
        discountValue: String(discountPercent),
        maxUses: unlimitedUses,
        isActive: true,
        externalId: ourId,
      });
      if (response.status === 409) {
        throw new BookingSystemError(
          `Vayada already has an active code ${code} at this hotel. Retire it on the hotel's Promos page in Vayada, then send the codes again.`,
        );
      }
      if (!response.ok) throw await problem(response);
      return read(promoCodeAnswer, await response.json()).promoCodeId;
    },

    async retireCode(session, externalCodeId) {
      const response = await api(session, "DELETE", `/promo-codes/${encodeURIComponent(externalCodeId)}`);
      // A code Vayada doesn't have anymore counts as retired.
      if (!response.ok && response.status !== 404) throw await problem(response);
    },

    async readEvent(request) {
      const body = await request.text();
      if (!signedByVayada(request.headers.get("vayada-signature"), body)) return null;
      const event = read(eventSchema, JSON.parse(body));
      if (bookingEvents.has(event.type)) {
        return {
          type: "booking",
          eventId: event.id,
          externalHotelId: event.hotelId,
          booking: read(bookingSchema, event.booking),
        };
      }
      if (event.type === "connection.revoked") {
        return { type: "disconnected", eventId: event.id, externalHotelId: event.hotelId };
      }
      return { type: "other" };
    },

    async bookingsChangedSince(session, since) {
      const updates: BookingUpdate[] = [];
      let cursor: string | null | undefined;
      // A limit, in case Vayada never stops answering with another page.
      for (let page = 0; page < 1000; page++) {
        const query = new URLSearchParams({ updatedSince: since.toISOString(), ...(cursor && { cursor }) });
        const response = await api(session, "GET", `/bookings?${query}`);
        if (!response.ok) throw await problem(response);
        const answer = read(bookingsPage, await response.json());
        updates.push(...answer.bookings);
        cursor = answer.nextCursor;
        if (!cursor) return updates;
      }
      throw new BookingSystemError("Vayada kept sending more bookings. Try again later.");
    },
  };
}

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BookingSystemError("Vayada sent an answer Siezto doesn't understand.");
  return result.data;
}

function refused(): BookingSystemError {
  return new BookingSystemError("Vayada refused Siezto for this hotel. Connect it again.");
}

// Turns a refusal from Vayada into a message for the admin.
async function problem(response: Response): Promise<BookingSystemError> {
  if (response.status === 401 || response.status === 403) return refused();
  if (response.status === 429) return new BookingSystemError("Vayada is busy. Try again in a minute.");
  const answer = (await response.json().catch(() => null)) as { error?: string | { message?: string } } | null;
  const error = answer?.error;
  const message = typeof error === "string" ? error : error?.message;
  return new BookingSystemError(`Vayada answered ${response.status}${message ? `: ${message}` : ""}.`);
}
