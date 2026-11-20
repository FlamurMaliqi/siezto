import { randomBytes } from "node:crypto";

// A pretend Hostaway for the tests, with the parts of its API that Creator
// Links uses (docs/research/hostaway.md). It keeps one account in memory:
// coupons the owner made by hand, bookings guests made with them, and the
// webhooks Creator Links set up. Guests book and cancel through `book` and
// `cancel`, which send the webhooks. Hostaway's docs don't show a webhook's
// body; this one sends the reservation in `data` and its id in `objectId`.

export const fakeHostawayAccount = { accountId: "48213", apiKey: "fake-hostaway-api-key" };

export type FakeHostawayOptions = {
  // Sends one webhook. Tests hand it straight to Creator Links.
  deliver: (request: Request) => Promise<Response>;
  now?: () => number;
  // Items per page of a list.
  pageSize?: number;
};

type Reservation = {
  id: number;
  listingMapId: number;
  status: string;
  arrivalDate: string;
  departureDate: string;
  currency: string;
  totalPrice: number;
  cleaningFee: number;
  taxAmount: number | null;
  updatedOn: number;
};

const nightly = 140;
const cleaning = 60;

export function createFakeHostaway(options: FakeHostawayOptions) {
  const now = options.now ?? Date.now;
  const state = {
    tokens: new Map<string, { createdAt: number; revoked: boolean }>(),
    webhooks: [] as { id: number; url: string; login: string; password: string }[],
    coupons: [] as { id: number; name: string; type: "percentage"; amount: number; isActive: number }[],
    reservations: [] as Reservation[],
    reservationCoupons: [] as {
      id: number;
      reservationId: number;
      couponId: number;
      couponName: string;
      reservationBasePrice: number;
      couponPrice: number;
    }[],
    // Webhooks answered with anything but 2xx.
    failedWebhooks: 0,
    // While on, webhooks aren't sent, so catching up can be tried.
    losingWebhooks: false,
  };
  let nextId = 1000;

  const ok = (result: unknown, extra: object = {}) => Response.json({ status: "success", result, ...extra });
  const fail = (status: number, result: string) => Response.json({ status: "fail", result }, { status });

  // A token works from a second after it's made until it's revoked.
  function signedIn(request: Request): boolean {
    const token = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    const known = state.tokens.get(token);
    return known !== undefined && !known.revoked && now() - known.createdAt >= 1000;
  }

  function page<T>(items: T[], url: URL) {
    const limit = Number(url.searchParams.get("limit") ?? options.pageSize ?? 100);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    return ok(items.slice(offset, offset + limit), { limit, offset, count: items.length });
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/v1/accessTokens" && request.method === "POST") {
      const form = new URLSearchParams(await request.text());
      if (form.get("client_id") !== fakeHostawayAccount.accountId || form.get("client_secret") !== fakeHostawayAccount.apiKey) {
        return fail(403, "Invalid client credentials.");
      }
      const token = randomBytes(24).toString("base64url");
      state.tokens.set(token, { createdAt: now(), revoked: false });
      return Response.json({ token_type: "Bearer", expires_in: 63072000, access_token: token });
    }
    if (path === "/v1/accessTokens" && request.method === "DELETE") {
      const token = state.tokens.get(url.searchParams.get("token") ?? "");
      if (token) token.revoked = true;
      return ok([]);
    }
    if (!signedIn(request)) return fail(403, "Unauthorized.");

    if (path === "/v1/webhooks/unifiedWebhooks" && request.method === "POST") {
      const body = await request.json();
      const webhook = { id: nextId++, url: body.url, login: body.login, password: body.password };
      state.webhooks.push(webhook);
      return ok({ ...webhook, isEnabled: 1, alertingEmailAddress: null });
    }
    const webhook = path.match(/^\/v1\/webhooks\/unifiedWebhooks\/(\d+)$/);
    if (webhook && request.method === "DELETE") {
      const before = state.webhooks.length;
      state.webhooks = state.webhooks.filter((w) => w.id !== Number(webhook[1]));
      return state.webhooks.length < before ? ok([]) : fail(404, "Webhook not found.");
    }

    const one = path.match(/^\/v1\/reservations\/(\d+)$/);
    if (one && request.method === "GET") {
      const reservation = state.reservations.find((r) => r.id === Number(one[1]));
      return reservation ? ok(reservation) : fail(404, "Reservation not found.");
    }
    if (path === "/v1/reservations" && request.method === "GET") {
      // Newest change first; afterId continues after that reservation.
      const from = url.searchParams.get("departureStartDate") ?? "";
      const all = state.reservations
        .filter((r) => r.departureDate >= from)
        .sort((a, b) => b.updatedOn - a.updatedOn || b.id - a.id);
      const afterId = url.searchParams.get("afterId");
      const start = afterId ? all.findIndex((r) => r.id === Number(afterId)) + 1 : 0;
      const limit = Number(url.searchParams.get("limit") ?? options.pageSize ?? 100);
      return ok(all.slice(start, start + limit));
    }
    if (path === "/v1/reservationCoupons" && request.method === "GET") return page(state.reservationCoupons, url);
    if (path === "/v1/coupons" && request.method === "GET") return page(state.coupons, url);
    return fail(404, "Not found.");
  }

  async function sendWebhooks(event: string, reservation: Reservation) {
    if (state.losingWebhooks) return;
    for (const webhook of state.webhooks) {
      const response = await options.deliver(
        new Request(webhook.url, {
          method: "POST",
          headers: {
            authorization: `Basic ${Buffer.from(`${webhook.login}:${webhook.password}`).toString("base64")}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            object: "reservation",
            event,
            accountId: Number(fakeHostawayAccount.accountId),
            listingMapId: reservation.listingMapId,
            objectId: reservation.id,
            data: reservation,
          }),
        }),
      );
      if (!response.ok) state.failedWebhooks++;
    }
  }

  return {
    state,
    handle,

    // What the owner does in Reservations > Coupons.
    addCoupon(name: string, percent: number) {
      state.coupons.push({ id: nextId++, name, type: "percentage", amount: percent, isActive: 1 });
    },

    // A guest books on the Booking Website, typing a code at checkout or not.
    async book(stay: { arrivalDate: string; departureDate: string; coupon?: string }) {
      const nights = Math.round((Date.parse(stay.departureDate) - Date.parse(stay.arrivalDate)) / 86_400_000);
      const base = nights * nightly;
      const coupon = state.coupons.find((c) => c.name === stay.coupon && c.isActive);
      if (stay.coupon && !coupon) throw new Error(`There's no active coupon ${stay.coupon}.`);
      const room = coupon ? Math.round(base * (100 - coupon.amount)) / 100 : base;
      const reservation: Reservation = {
        id: nextId++,
        listingMapId: 40160,
        status: "new",
        arrivalDate: stay.arrivalDate,
        departureDate: stay.departureDate,
        currency: "EUR",
        totalPrice: room + cleaning,
        cleaningFee: cleaning,
        taxAmount: null,
        updatedOn: now(),
      };
      state.reservations.push(reservation);
      if (coupon) {
        state.reservationCoupons.push({
          id: nextId++,
          reservationId: reservation.id,
          couponId: coupon.id,
          couponName: coupon.name,
          reservationBasePrice: base,
          couponPrice: room,
        });
      }
      await sendWebhooks("reservation.created", reservation);
      return reservation;
    },

    // The guest or the owner cancels a booking.
    async cancel(reservationId: number) {
      const reservation = state.reservations.find((r) => r.id === reservationId);
      if (!reservation) throw new Error(`There's no reservation ${reservationId}.`);
      reservation.status = "cancelled";
      reservation.updatedOn = now();
      await sendWebhooks("reservation.updated", reservation);
    },

    // Makes every token stop working, like one that ran out.
    expireTokens() {
      for (const token of state.tokens.values()) token.revoked = true;
    },
  };
}
