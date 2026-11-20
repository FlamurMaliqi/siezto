import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { createGuestyConnector } from "@/lib/booking-systems/guesty";

// A pretend Guesty, following Guesty's Open API as written down in
// docs/research/guesty.md, so tests never call the real one. It keeps one
// account in memory: its OAuth application, the coupons the owner made by
// hand, webhook subscriptions and reservations. Guests book and owners cancel
// through `book` and `cancel`, and it sends signed webhook messages the way
// Guesty does, through Svix.

// The pretend account's OAuth application. Only for this fake, never for a real Guesty.
export const fakeGuestyKey = { clientId: "fake-guesty-client", clientSecret: "fake-guesty-secret" };

export type FakeGuestyOptions = {
  // Sends one webhook message. Tests hand it straight to Creator Links.
  deliver: (request: Request) => Promise<Response>;
  now?: () => number;
};

type Status = "confirmed" | "canceled" | "checked_out";

export type FakeReservation = {
  reservationId: string;
  confirmationCode: string;
  status: Status;
  checkInDateLocalized: string;
  checkOutDateLocalized: string;
  lastUpdatedAt: string;
  coupon: string | null;
  // Guesty's money is in the currency's units, not cents.
  accommodationFareNet: number;
  subTotalPrice: number;
};

const events = new Set(["reservation.created.v2", "reservation.updated.v2", "reservation.new", "reservation.updated"]);
const nightlyRate = 150;
const cleaningFee = 60;
const tokenSeconds = 24 * 60 * 60;

export function createFakeGuesty(options: FakeGuestyOptions) {
  const now = options.now ?? Date.now;
  const account = { id: "6605fake0000000000000001", name: "Seaside Cottages", currency: "EUR" };
  const state = {
    // Every token request, failed or not: Guesty allows 5 a day per client ID.
    tokenRequests: [] as number[],
    tokens: new Map<string, number>(),
    coupons: [] as { code: string; percent: number; active: boolean }[],
    webhooks: [] as { _id: string; url: string; events: string[]; secret: string }[],
    reservations: [] as FakeReservation[],
    // While on, webhook messages aren't sent, so catching up can be tried.
    losingUpdates: false,
    // While on, the reservations report hasn't caught up with new bookings.
    reportBehind: false,
    // The owner deleted Creator Links' OAuth application in Guesty.
    keyDeleted: false,
    // Each call to the API, like "GET /v1/accounts/me".
    calls: [] as string[],
    sent: [] as { event: string; status: number }[],
  };
  const iso = () => new Date(now()).toISOString();

  function token(form: URLSearchParams): Response {
    state.tokenRequests.push(now());
    const today = state.tokenRequests.filter((time) => time > now() - tokenSeconds * 1000);
    if (today.length > 5) return json({ message: "Too many token requests" }, 429);
    if (
      form.get("grant_type") !== "client_credentials" ||
      form.get("scope") !== "open-api" ||
      form.get("client_id") !== fakeGuestyKey.clientId ||
      form.get("client_secret") !== fakeGuestyKey.clientSecret ||
      state.keyDeleted
    ) {
      return json({ error: "invalid_client" }, 401);
    }
    const accessToken = randomBytes(24).toString("base64url");
    state.tokens.set(accessToken, now() + tokenSeconds * 1000);
    return json({ token_type: "Bearer", access_token: accessToken, expires_in: tokenSeconds, scope: "open-api" });
  }

  function signedIn(request: Request): boolean {
    const accessToken = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    return !state.keyDeleted && (state.tokens.get(accessToken) ?? 0) > now();
  }

  // GET /v1/reservations-v3/search
  function search(query: URLSearchParams): Response {
    const ids = query.get("filter[reservationId]")?.split(",");
    const since = query.get("filter[lastUpdatedAt][gte]");
    const skip = Number(query.get("skip") ?? 0);
    const limit = Math.min(Number(query.get("limit") ?? 25), 100);
    let found = state.reservations.filter(
      (r) => (!ids || ids.includes(r.reservationId)) && (!since || r.lastUpdatedAt >= since),
    );
    if (query.get("sort") === "lastUpdatedAt") found = found.toSorted((a, b) => a.lastUpdatedAt.localeCompare(b.lastUpdatedAt));
    const results = found.slice(skip, skip + limit).map((r) => ({
      reservationId: r.reservationId,
      confirmationCode: r.confirmationCode,
      status: r.status,
      checkInDateLocalized: r.checkInDateLocalized,
      checkOutDateLocalized: r.checkOutDateLocalized,
      lastUpdatedAt: r.lastUpdatedAt,
      source: "Booking Engine",
      channel: "direct",
    }));
    return json({ results, pagination: { skip, limit, hasMore: skip + limit < found.length } });
  }

  // GET /v1/reservations-reports/reservations/search
  function report(query: URLSearchParams): Response {
    const codes = query.get("filter[confirmationCode][in]")?.split(",") ?? [];
    const results = state.reportBehind
      ? []
      : state.reservations
          .filter((r) => codes.includes(r.confirmationCode))
          .map((r) => ({
            reservationId: r.reservationId,
            confirmationCode: r.confirmationCode,
            status: r.status,
            // Guesty's report shows codes in capitals.
            money: { currency: account.currency, coupon: r.coupon ? { code: r.coupon.toUpperCase() } : null },
          }));
    return json({ results, pagination: { skip: 0, limit: 100, hasMore: false } });
  }

  // GET /v1/guest-folio/overview
  function folio(query: URLSearchParams): Response {
    const ids = query.get("reservationIds")?.split(",") ?? [];
    const fields = query.get("fields")?.split(",") ?? [];
    if (fields.length === 0) return json({ message: "fields is required" }, 400);
    const results = state.reservations
      .filter((r) => ids.includes(r.reservationId))
      .map((r) => {
        const all: Record<string, unknown> = {
          currency: account.currency,
          subTotalPrice: r.subTotalPrice,
          accommodationFareNet: r.accommodationFareNet,
        };
        return { reservationId: r.reservationId, ...Object.fromEntries(fields.map((field) => [field, all[field]])) };
      });
    const notFound = ids.filter((id) => !results.some((result) => result.reservationId === id));
    return json({ results, notFound });
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    state.calls.push(route);
    if (route === "POST /oauth2/token") return token(new URLSearchParams(await request.text()));
    if (!signedIn(request)) return json({ message: "Unauthorized" }, 401);

    if (route === "GET /v1/accounts/me") return json(account);
    if (route === "GET /v1/reservations-v3/search") return search(url.searchParams);
    if (route === "GET /v1/reservations-reports/reservations/search") return report(url.searchParams);
    if (route === "GET /v1/guest-folio/overview") return folio(url.searchParams);
    if (route === "GET /v1/webhooks") return json(state.webhooks.map(({ secret, ...webhook }) => webhook));
    if (route === "GET /v1/webhooks-v2/secret") {
      const webhook = state.webhooks.find((w) => w.url === url.searchParams.get("url"));
      return webhook ? json({ secret: webhook.secret }) : json({ message: "Not found" }, 404);
    }
    if (route === "POST /v1/webhooks" || request.method === "PUT") {
      const body = (await request.json()) as { url?: string; events?: string[] };
      if (!body.url?.startsWith("https://") || !body.events?.length || !body.events.every((e) => events.has(e))) {
        return json({ message: "Webhook request is invalid" }, 400);
      }
      if (request.method === "PUT") {
        const webhook = state.webhooks.find((w) => url.pathname === `/v1/webhooks/${w._id}`);
        if (!webhook || webhook.url !== body.url) return json({ message: "Webhook request is invalid" }, 400);
        webhook.events = body.events;
        return new Response(null, { status: 204 });
      }
      const webhook = {
        _id: randomBytes(12).toString("hex"),
        url: body.url,
        events: body.events,
        secret: `whsec_${randomBytes(24).toString("base64")}`,
      };
      state.webhooks.push(webhook);
      const { secret, ...answer } = webhook;
      return json({ accountId: account.id, ...answer }, 201);
    }
    if (request.method === "DELETE" && url.pathname.startsWith("/v1/webhooks/")) {
      // 204 whether or not the webhook was there.
      state.webhooks = state.webhooks.filter((w) => url.pathname !== `/v1/webhooks/${w._id}`);
      return new Response(null, { status: 204 });
    }
    return json({ message: "Not found" }, 404);
  }

  // Sends a v2 reservation message to every address subscribed to it.
  async function notify(event: string, r: FakeReservation, meta: Record<string, unknown> = {}) {
    if (state.losingUpdates) return;
    const body = JSON.stringify({
      data: {
        accountId: account.id,
        reservationId: r.reservationId,
        confirmationCode: r.confirmationCode,
        status: r.status,
        checkInDateLocalized: r.checkInDateLocalized,
        checkOutDateLocalized: r.checkOutDateLocalized,
        platform: "direct",
      },
      event,
      meta: { eventId: randomUUID(), publishedAt: iso(), ...meta },
    });
    for (const webhook of state.webhooks.filter((w) => w.events.includes(event))) {
      const response = await options.deliver(signedMessage(webhook.url, webhook.secret, body, now()));
      state.sent.push({ event, status: response.status });
    }
  }

  return {
    account,
    state,
    handle,

    // The owner makes a coupon by hand in Guesty.
    addCoupon(code: string, percent: number) {
      state.coupons.push({ code: code.toUpperCase(), percent, active: true });
    },

    // A guest books on the owner's booking site, maybe with a coupon.
    async book(input: { checkIn: string; checkOut: string; coupon?: string }) {
      const coupon = input.coupon && state.coupons.find((c) => c.code === input.coupon?.toUpperCase() && c.active);
      if (input.coupon && !coupon) throw new Error(`Guesty doesn't know the coupon ${input.coupon}.`);
      const nights = Math.round((Date.parse(input.checkOut) - Date.parse(input.checkIn)) / 86_400_000);
      // Coupons are taken off the room price only, never the fees.
      const room = nightlyRate * nights * (1 - (coupon ? coupon.percent : 0) / 100);
      const reservation: FakeReservation = {
        reservationId: randomBytes(12).toString("hex"),
        confirmationCode: `GY-${randomBytes(6).toString("base64url")}`,
        status: "confirmed",
        checkInDateLocalized: input.checkIn,
        checkOutDateLocalized: input.checkOut,
        lastUpdatedAt: iso(),
        coupon: input.coupon ?? null,
        accommodationFareNet: room,
        subTotalPrice: room + cleaningFee,
      };
      state.reservations.push(reservation);
      await notify("reservation.created.v2", reservation);
      return reservation;
    },

    // The owner or the guest cancels a booking.
    async cancel(reservationId: string) {
      const reservation = state.reservations.find((r) => r.reservationId === reservationId);
      if (!reservation) throw new Error(`No reservation ${reservationId}.`);
      reservation.status = "canceled";
      reservation.lastUpdatedAt = iso();
      await notify("reservation.updated.v2", reservation, { subType: "CANCELED", changedFields: ["status", "canceledAt"] });
    },
  };
}

// A message signed the way Svix signs Guesty's: HMAC-SHA256 of
// "<id>.<timestamp>.<body>", keyed with the secret after "whsec_".
export function signedMessage(url: string, secret: string, body: string, at: number): Request {
  const id = `msg_${randomBytes(12).toString("base64url")}`;
  const timestamp = String(Math.floor(at / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": `v1,${signature}`,
    },
    body,
  });
}

// For tests: the real Guesty connector, talking to a pretend Guesty, with a
// clock the test can move. Webhook messages go to `takeIn` with the hotel id
// from their address, and get the answers Creator Links' webhook route gives.
export function pretendGuesty(takeIn: (hotelId: string, request: Request) => Promise<string>) {
  const clock = { now: Date.now() };
  const now = () => clock.now;
  const answers: Record<string, number> = { taken: 200, refused: 401, "not connected": 410 };
  // The address is .../webhooks/guesty/<hotel id>.
  const deliver = async (request: Request) => {
    const hotelId = new URL(request.url).pathname.split("/").at(-1) ?? "";
    // A failure answers 500, and Guesty sends the message again later.
    const result = await takeIn(hotelId, request).catch(() => "failed");
    return new Response(result, { status: answers[result] ?? 500 });
  };
  const fake = createFakeGuesty({ deliver, now });
  const connector = createGuestyConnector({
    apiUrl: "https://open-api.guesty.test",
    now,
    fetch: (url, init) => fake.handle(new Request(url, init)),
  });
  return { fake, connector, clock, deliver };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
