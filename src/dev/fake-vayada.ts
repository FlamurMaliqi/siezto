import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";

// A pretend Vayada that follows docs/vayada-contract.md, to build and test
// Creator Links before Vayada's side exists. It keeps one hotel in memory,
// with the codes Creator Links made there and a booking page that takes
// them. Its own page (/) cancels, changes and checks out bookings, and sends
// Creator Links the updates. `npm run fake-vayada` runs it on a laptop;
// tests call `handle` directly.

// Creator Links' pretend partner app. Only for this fake, never for a real Vayada.
export const fakeVayadaApp = {
  clientId: "creator-links-dev",
  clientSecret: "fake-client-secret",
  webhookSecret: "fake-webhook-secret",
};

export type FakeVayadaOptions = {
  // Where the fake runs, like http://localhost:4100. Also the hotel's booking page.
  baseUrl: string;
  // Where Creator Links takes in booking updates.
  webhookUrl: string;
  // Sends one update. The server uses fetch; tests hand it straight to Creator Links.
  deliver: (request: Request) => Promise<Response>;
  now?: () => number;
  // Bookings per page when Creator Links catches up.
  pageSize?: number;
};

type Status = "confirmed" | "cancelled" | "no_show" | "checked_out";

export type FakePromoCode = {
  promoCodeId: string;
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: string;
  maxUses: number;
  currentUses: number;
  isActive: boolean;
  status: "active" | "retired";
  externalId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type FakeBooking = {
  bookingId: string;
  reference: string;
  version: number;
  status: Status;
  promoCode: string | null;
  promoCodeId: string | null;
  checkIn: string;
  checkOut: string;
  roomCount: number;
  currency: string;
  totalAmount: string;
  extrasAmount: string;
  discountAmount: string;
  confirmedAt: string;
  cancelledAt: string | null;
};

export type BookingChange = "cancel" | "no_show" | "check_out" | "add_night" | "remove_code";

const nightlyCents = 14000;
const breakfastCents = 1500;
const changeEvents: Record<BookingChange, string> = {
  cancel: "booking.cancelled",
  no_show: "booking.no_show",
  check_out: "booking.checked_out",
  add_night: "booking.changed",
  remove_code: "booking.changed",
};

export function createFakeVayada(options: FakeVayadaOptions) {
  const now = options.now ?? Date.now;
  const pageSize = options.pageSize ?? 50;
  const hotel = {
    hotelId: "hotel-alpina",
    name: "Hotel Alpina",
    currency: "EUR",
    bookingPageUrl: options.baseUrl,
    rooms: [{ roomId: "double", name: "Double room" }],
  };
  const state = {
    connected: false,
    // While on, booking updates aren't sent, so catching up can be tried.
    losingUpdates: false,
    codes: [] as FakePromoCode[],
    bookings: [] as { booking: FakeBooking; breakfast: boolean; partner: boolean; updatedAt: number }[],
    sent: [] as { type: string; result: string }[],
  };
  const partnerCodeIds = new Set<string>();
  const approvals = new Map<string, { challenge: string; redirectUri: string; expiresAt: number }>();
  const accessTokens = new Map<string, number>();
  const refreshTokens = new Set<string>();

  const iso = () => new Date(now()).toISOString();

  function usableCode(text: string) {
    return state.codes.find(
      (code) =>
        code.code === text.toUpperCase() && code.status === "active" && code.isActive && code.currentUses < code.maxUses,
    );
  }

  function activeCode(text: string) {
    return state.codes.find((code) => code.code === text.toUpperCase() && code.status === "active");
  }

  function retire(code: FakePromoCode) {
    code.status = "retired";
    code.isActive = false;
    code.updatedAt = iso();
  }

  // Works out the price again, after the stay or the code changed.
  function price(entry: { booking: FakeBooking; breakfast: boolean }) {
    const { booking } = entry;
    const nights = Math.round((Date.parse(booking.checkOut) - Date.parse(booking.checkIn)) / 86_400_000);
    const room = nights * nightlyCents;
    const code = state.codes.find((c) => c.promoCodeId === booking.promoCodeId);
    const discount = !code
      ? 0
      : code.discountType === "percentage"
        ? Math.round((room * Number(code.discountValue)) / 100)
        : Math.min(room, Math.round(Number(code.discountValue) * 100));
    const extras = entry.breakfast ? nights * breakfastCents : 0;
    booking.totalAmount = decimal(room - discount + extras);
    booking.extrasAmount = decimal(extras);
    booking.discountAmount = decimal(discount);
  }

  async function send(type: string, booking?: FakeBooking) {
    if (state.losingUpdates) {
      state.sent.unshift({ type, result: "lost on purpose" });
      return;
    }
    const body = JSON.stringify({ id: randomUUID(), type, occurredAt: iso(), hotelId: hotel.hotelId, ...(booking && { booking }) });
    const time = Math.floor(now() / 1000);
    const signature = createHmac("sha256", fakeVayadaApp.webhookSecret).update(`${time}.${body}`).digest("hex");
    try {
      const response = await options.deliver(
        new Request(options.webhookUrl, {
          method: "POST",
          headers: { "content-type": "application/json", "vayada-signature": `t=${time},v1=${signature}` },
          body,
        }),
      );
      state.sent.unshift({ type, result: String(response.status) });
    } catch (error) {
      state.sent.unshift({ type, result: error instanceof Error ? error.message : "failed" });
    }
  }

  // What a guest does on the booking page.
  async function book(input: { code?: string | null; checkIn: string; checkOut: string; breakfast?: boolean }) {
    if (!(Date.parse(input.checkOut) > Date.parse(input.checkIn))) throw new Error("The check-out has to be after the check-in.");
    const code = input.code ? usableCode(input.code) : undefined;
    if (input.code && !code) throw new Error(`${input.code} isn't a working code here.`);
    if (code) code.currentUses += 1;
    const entry = {
      booking: {
        bookingId: randomUUID(),
        reference: `VAY-${randomBytes(3).toString("hex").toUpperCase()}`,
        version: 1,
        status: "confirmed" as Status,
        promoCode: code?.code ?? null,
        promoCodeId: code?.promoCodeId ?? null,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        roomCount: 1,
        currency: hotel.currency,
        totalAmount: "0.00",
        extrasAmount: "0.00",
        discountAmount: "0.00",
        confirmedAt: iso(),
        cancelledAt: null,
      },
      breakfast: input.breakfast ?? false,
      partner: code !== undefined && partnerCodeIds.has(code.promoCodeId),
      updatedAt: now(),
    };
    price(entry);
    state.bookings.push(entry);
    if (entry.partner) await send("booking.confirmed", entry.booking);
    return entry.booking;
  }

  // What the hotel's staff do to a booking.
  async function change(bookingId: string, what: BookingChange) {
    const entry = state.bookings.find((e) => e.booking.bookingId === bookingId);
    if (!entry || !(what in changeEvents)) throw new Error("No such booking or change.");
    const { booking } = entry;
    if (what === "cancel") {
      booking.status = "cancelled";
      booking.cancelledAt = iso();
    } else if (what === "no_show") {
      booking.status = "no_show";
    } else if (what === "check_out") {
      booking.status = "checked_out";
    } else if (what === "add_night") {
      booking.checkOut = new Date(Date.parse(booking.checkOut) + 86_400_000).toISOString().slice(0, 10);
    } else {
      booking.promoCode = null;
      booking.promoCodeId = null;
    }
    price(entry);
    booking.version += 1;
    entry.updatedAt = now();
    if (entry.partner) await send(changeEvents[what], booking);
    return booking;
  }

  // The hotel disconnects Creator Links, or Creator Links revokes its access.
  async function disconnect() {
    if (!state.connected) return;
    state.connected = false;
    accessTokens.clear();
    refreshTokens.clear();
    for (const code of state.codes) if (partnerCodeIds.has(code.promoCodeId) && code.status === "active") retire(code);
    await send("connection.revoked");
  }

  // A code the hotel made on its Promos page, not through Creator Links.
  function addCodeByHand(text: string, percent: number) {
    const code = newCode({ code: text.toUpperCase(), discountType: "percentage", discountValue: String(percent), maxUses: 100 });
    state.codes.push(code);
    return code;
  }

  function newCode(fields: Pick<FakePromoCode, "code" | "discountType" | "discountValue" | "maxUses"> & { externalId?: string | null }) {
    return {
      promoCodeId: randomUUID(),
      currentUses: 0,
      isActive: true,
      status: "active" as const,
      externalId: null,
      createdAt: iso(),
      updatedAt: iso(),
      ...fields,
    };
  }

  function checkApprovalLink(params: URLSearchParams) {
    if (
      params.get("client_id") !== fakeVayadaApp.clientId ||
      params.get("response_type") !== "code" ||
      params.get("code_challenge_method") !== "S256" ||
      !params.get("code_challenge") ||
      !URL.canParse(params.get("redirect_uri") ?? "")
    ) {
      throw new Error("This approval link is wrong.");
    }
  }

  // Where the hotel goes back to after clicking Allow or Cancel.
  function approvalAnswer(params: URLSearchParams, allow: boolean): string {
    const back = new URL(params.get("redirect_uri") ?? "");
    back.searchParams.set("state", params.get("state") ?? "");
    if (!allow) {
      back.searchParams.set("error", "access_denied");
      return back.toString();
    }
    const code = randomBytes(16).toString("hex");
    approvals.set(code, {
      challenge: params.get("code_challenge") ?? "",
      redirectUri: params.get("redirect_uri") ?? "",
      expiresAt: now() + 10 * 60 * 1000,
    });
    back.searchParams.set("code", code);
    return back.toString();
  }

  async function token(request: Request): Promise<Response> {
    if (!isPartnerApp(request)) return json({ error: "invalid_client" }, 401);
    const form = new URLSearchParams(await request.text());
    if (form.get("grant_type") === "authorization_code") {
      const code = form.get("code") ?? "";
      const approval = approvals.get(code);
      approvals.delete(code);
      const challenge = createHash("sha256")
        .update(form.get("code_verifier") ?? "")
        .digest("base64url");
      if (!approval || approval.expiresAt < now() || approval.redirectUri !== form.get("redirect_uri") || approval.challenge !== challenge) {
        return json({ error: "invalid_grant" }, 400);
      }
    } else if (form.get("grant_type") === "refresh_token") {
      // The old refresh token stops working.
      if (!refreshTokens.delete(form.get("refresh_token") ?? "")) return json({ error: "invalid_grant" }, 400);
    } else {
      return json({ error: "unsupported_grant_type" }, 400);
    }
    const accessToken = randomBytes(16).toString("hex");
    const refreshToken = randomBytes(16).toString("hex");
    accessTokens.set(accessToken, now() + 3600 * 1000);
    refreshTokens.add(refreshToken);
    state.connected = true;
    return json({
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: refreshToken,
      scope: "promo_codes bookings",
      hotel: { hotelId: hotel.hotelId, name: hotel.name },
    });
  }

  function isPartnerApp(request: Request) {
    const login = Buffer.from(`${fakeVayadaApp.clientId}:${fakeVayadaApp.clientSecret}`).toString("base64");
    return request.headers.get("authorization") === `Basic ${login}`;
  }

  function hasAccess(request: Request) {
    const expiresAt = accessTokens.get(request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
    return expiresAt !== undefined && expiresAt > now();
  }

  async function partnerApi(request: Request, url: URL): Promise<Response> {
    const route = `${request.method} ${url.pathname.slice("/partner/v1".length)}`;
    if (route === "GET /hotel") return json({ ...hotel, promoCodesEnabled: true });
    if (route === "GET /promo-codes") return json({ promoCodes: state.codes.filter((c) => partnerCodeIds.has(c.promoCodeId)) });
    if (route === "POST /promo-codes") {
      const body = (await request.json()) as Record<string, unknown>;
      const code = String(body.code ?? "").toUpperCase();
      const { discountType } = body;
      const maxUses = body.maxUses === undefined ? 1 : Number(body.maxUses);
      if (!/^[A-Z0-9_-]{2,40}$/.test(code)) return problem(400, "invalid_payload", "A code is 2 to 40 letters, numbers, _ or -.");
      if (discountType !== "percentage" && discountType !== "fixed") {
        return problem(400, "invalid_payload", "discountType is percentage or fixed.");
      }
      if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 2147483647) {
        return problem(400, "invalid_payload", "maxUses is from 1 to 2147483647.");
      }
      if (activeCode(code)) return problem(409, "conflict", `${code} is already an active code at this hotel.`);
      const created = newCode({
        code,
        discountType,
        discountValue: String(body.discountValue),
        maxUses,
        externalId: typeof body.externalId === "string" ? body.externalId : null,
      });
      created.isActive = body.isActive !== false;
      state.codes.push(created);
      partnerCodeIds.add(created.promoCodeId);
      return json(created, 201);
    }
    const codeRoute = /^(PATCH|DELETE) \/promo-codes\/([^/]+)$/.exec(route);
    if (codeRoute) {
      const id = decodeURIComponent(codeRoute[2]);
      const code = state.codes.find((c) => c.promoCodeId === id && partnerCodeIds.has(id));
      if (!code) return problem(404, "not_found", "No such code.");
      if (codeRoute[1] === "DELETE") {
        retire(code);
        return new Response(null, { status: 204 });
      }
      const body = (await request.json()) as Record<string, unknown>;
      if (typeof body.isActive === "boolean") code.isActive = body.isActive;
      if (body.discountValue !== undefined) code.discountValue = String(body.discountValue);
      code.updatedAt = iso();
      return json(code);
    }
    if (route === "GET /bookings") {
      const since = Date.parse(url.searchParams.get("updatedSince") ?? "");
      if (Number.isNaN(since)) return problem(400, "invalid_payload", "updatedSince is a time.");
      const changed = state.bookings.filter((e) => e.partner && e.updatedAt >= since).sort((a, b) => a.updatedAt - b.updatedAt);
      const start = Number(url.searchParams.get("cursor") ?? 0);
      const end = start + pageSize;
      return json({ bookings: changed.slice(start, end).map((e) => e.booking), nextCursor: end < changed.length ? String(end) : null });
    }
    const bookingRoute = /^GET \/bookings\/([^/]+)$/.exec(route);
    if (bookingRoute) {
      const entry = state.bookings.find((e) => e.partner && e.booking.bookingId === decodeURIComponent(bookingRoute[1]));
      return entry ? json(entry.booking) : problem(404, "not_found", "No such booking.");
    }
    return problem(404, "not_found", "No such call.");
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    try {
      if (url.pathname.startsWith("/partner/v1/")) {
        return hasAccess(request) ? await partnerApi(request, url) : problem(401, "unauthenticated", "Sign in first.");
      }
      if (route === "POST /partner/oauth/token") return await token(request);
      if (route === "POST /partner/oauth/revoke") {
        if (!isPartnerApp(request)) return json({ error: "invalid_client" }, 401);
        await disconnect();
        return new Response(null, { status: 200 });
      }
      if (route === "GET /partner/oauth/authorize") {
        checkApprovalLink(url.searchParams);
        return html(approvalPage(url.searchParams));
      }
      if (route === "POST /partner/oauth/authorize") {
        const form = await request.formData();
        const params = new URLSearchParams();
        for (const name of ["redirect_uri", "state", "code_challenge"]) params.set(name, String(form.get(name) ?? ""));
        return redirect(approvalAnswer(params, form.get("answer") === "allow"));
      }
      if (route === "GET /") return html(controlPage(url.searchParams.get("booked")));
      if (route === "GET /book") return html(bookingPage(url.searchParams.get("promoCode") ?? ""));
      if (route === "POST /book") {
        const form = await request.formData();
        const booking = await book({
          code: String(form.get("promoCode") ?? "").trim() || null,
          checkIn: String(form.get("checkIn")),
          checkOut: String(form.get("checkOut")),
          breakfast: form.get("breakfast") === "on",
        });
        return redirect(`/?booked=${booking.reference}`);
      }
      const changeRoute = /^POST \/bookings\/([^/]+)\/([a-z_]+)$/.exec(route);
      if (changeRoute) {
        await change(decodeURIComponent(changeRoute[1]), changeRoute[2] as BookingChange);
        return redirect("/");
      }
      if (route === "POST /disconnect") {
        await disconnect();
        return redirect("/");
      }
      if (route === "POST /lose-updates") {
        state.losingUpdates = !state.losingUpdates;
        return redirect("/");
      }
      return new Response("Not found", { status: 404 });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong.";
      return html(page("Pretend Vayada", `<p>${escape(message)}</p><p><a href="/">Back</a></p>`), 400);
    }
  }

  function approvalPage(params: URLSearchParams) {
    const hidden = ["redirect_uri", "state", "code_challenge"]
      .map((name) => `<input type="hidden" name="${name}" value="${escape(params.get(name) ?? "")}">`)
      .join("");
    return page(
      "Allow Creator Links?",
      `<p>You're signed in to ${escape(hotel.name)}'s admin (pretend).</p>
      <p><strong>Allow Creator Links to make discount codes and see the bookings that use them?</strong></p>
      <form method="post">${hidden}
        <button name="answer" value="allow">Allow</button> <button name="answer" value="deny">Cancel</button>
      </form>`,
    );
  }

  function bookingPage(promoCode: string) {
    const code = promoCode ? usableCode(promoCode) : undefined;
    const today = new Date(now());
    const day = (offset: number) => new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    const note = !promoCode
      ? ""
      : code
        ? `<p>Code ${escape(code.code)}: ${code.discountType === "percentage" ? `${escape(code.discountValue)}% off` : `${escape(code.discountValue)} ${hotel.currency} off`} the room.</p>`
        : `<p>${escape(promoCode)} isn't a working code here.</p>`;
    return page(
      `Book ${hotel.name}`,
      `<p>A double room, ${decimal(nightlyCents)} ${hotel.currency} a night.</p>${note}
      <form method="post" action="/book">
        <label>Promo code <input name="promoCode" value="${escape(promoCode)}"></label>
        <label>Check-in <input name="checkIn" type="date" value="${day(30)}" required></label>
        <label>Check-out <input name="checkOut" type="date" value="${day(33)}" required></label>
        <label><input name="breakfast" type="checkbox"> Breakfast, ${decimal(breakfastCents)} ${hotel.currency} a night</label>
        <button>Book</button>
      </form>`,
    );
  }

  function controlPage(booked: string | null) {
    const codeRows = state.codes
      .map(
        (c) =>
          `<tr><td>${escape(c.code)}</td><td>${escape(c.discountValue)}${c.discountType === "percentage" ? "%" : ` ${hotel.currency}`}</td><td>${c.currentUses} of ${c.maxUses}</td><td>${c.status}</td><td>${partnerCodeIds.has(c.promoCodeId) ? "Managed by Creator Links" : "By hand"}</td></tr>`,
      )
      .join("");
    const bookingRows = state.bookings
      .map(({ booking: b, partner }) => {
        const buttons = (["cancel", "no_show", "check_out", "add_night", "remove_code"] as const)
          .map((what) => `<form method="post" action="/bookings/${b.bookingId}/${what}"><button>${what.replace("_", " ")}</button></form>`)
          .join("");
        return `<tr><td>${b.reference}</td><td>${escape(b.promoCode ?? "–")}</td><td>${b.checkIn} → ${b.checkOut}</td><td>${b.totalAmount} (extras ${b.extrasAmount})</td><td>${b.status}</td><td>${b.version}</td><td>${partner ? "yes" : "no"}</td><td class="buttons">${buttons}</td></tr>`;
      })
      .join("");
    const sentRows = state.sent
      .slice(0, 10)
      .map((s) => `<li>${escape(s.type)}: ${escape(s.result)}</li>`)
      .join("");
    return page(
      `Pretend Vayada: ${hotel.name}`,
      `${booked ? `<p><strong>Booked ${escape(booked)}.</strong></p>` : ""}
      <p>Creator Links is ${state.connected ? "connected" : "not connected"}.
        ${state.connected ? `<form method="post" action="/disconnect"><button>Disconnect Creator Links</button></form>` : ""}</p>
      <p>Book like a guest: open a creator's link, or <a href="/book">the booking page</a>.</p>
      <h2>Promo codes</h2>
      <table><tr><th>Code</th><th>Discount</th><th>Uses</th><th>Status</th><th>Made</th></tr>${codeRows}</table>
      <h2>Bookings</h2>
      <table><tr><th>Reference</th><th>Code</th><th>Stay</th><th>Total</th><th>Status</th><th>Version</th><th>Reported</th><th></th></tr>${bookingRows}</table>
      <h2>Booking updates sent to Creator Links</h2>
      <form method="post" action="/lose-updates"><button>${state.losingUpdates ? "Stop losing updates" : "Lose the next updates"}</button></form>
      <ul>${sentRows}</ul>`,
    );
  }

  return {
    handle,
    state,
    hotel,
    book,
    change,
    disconnect,
    addCodeByHand,
    // What the hotel's Allow button does, for tests: answers where the hotel
    // is sent back to.
    approve(approvalUrl: string): string {
      const params = new URL(approvalUrl).searchParams;
      checkApprovalLink(params);
      return approvalAnswer(params, true);
    },
  };
}

function decimal(cents: number) {
  return (cents / 100).toFixed(2);
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function problem(status: number, code: string, message: string) {
  return json({ error: { code, message, details: [] } }, status);
}

function redirect(location: string) {
  return new Response(null, { status: 302, headers: { location } });
}

function html(body: string, status = 200) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><style>
body { font-family: system-ui, sans-serif; max-width: 960px; margin: 24px auto; padding: 0 16px; line-height: 1.5; }
table { border-collapse: collapse; width: 100%; font-size: 0.9rem; } th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid #ddd; }
form { display: inline; } label { display: block; margin: 8px 0; } .buttons form { margin-right: 4px; }
</style></head><body><h1>${escape(title)}</h1>${body}</body></html>`;
}

function escape(text: string) {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
