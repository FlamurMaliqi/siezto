import { createHmac, randomBytes, randomUUID } from "node:crypto";

// A pretend Lodgify that follows its documentation (docs/research/lodgify.md),
// to build and test Creator Links without a Lodgify account. It keeps one
// owner's account in memory: one rental, the promotion codes the owner made
// by hand, the bookings, and the webhooks Creator Links subscribed. Its own
// page (/) books like a guest, makes codes like the owner, and cancels or
// changes bookings, which sends Creator Links the webhooks.
// `npm run fake-lodgify` runs it on a laptop; tests call `handle` directly.

// The owner's pretend API key. Only for this fake, never for a real Lodgify.
export const fakeLodgifyKey = "fake-lodgify-key";

export type FakeLodgifyOptions = {
  // Sends one webhook. The server uses fetch; tests hand it straight to Creator Links.
  deliver: (request: Request) => Promise<Response>;
  now?: () => number;
};

type Status = "Open" | "Tentative" | "Booked" | "Declined";

export type FakeLodgifyBooking = {
  id: number;
  arrival: string;
  departure: string;
  status: Status;
  promotionCode: string | null;
  breakfast: boolean;
  canceledAt: string | null;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: number;
};

export type LodgifyChange = "cancel" | "add_night" | "book";

const webhookEvents = new Set([
  "rate_change",
  "availability_change",
  "booking_new_any_status",
  "booking_new_status_booked",
  "booking_change",
  "booking_status_change_booked",
  "booking_status_change_tentative",
  "booking_status_change_open",
  "booking_status_change_declined",
  "guest_message_received",
]);
const nightlyCents = 12000;
const cleaningCents = 4000;
const breakfastCents = 1000;

export function createFakeLodgify(options: FakeLodgifyOptions) {
  const now = options.now ?? Date.now;
  const rental = { id: 501, name: "Seaside Cottage", roomTypeId: 601 };
  const state = {
    apiKey: fakeLodgifyKey,
    // While on, webhooks aren't sent, so catching up can be tried.
    losingUpdates: false,
    // Promotion codes the owner made by hand, with their discount in percent.
    // Lodgify's codes are case-sensitive.
    promotions: [] as { code: string; percent: number }[],
    webhooks: [] as { id: string; event: string; url: string; secret: string }[],
    bookings: [] as FakeLodgifyBooking[],
    sent: [] as { event: string; result: string }[],
  };
  let nextBookingId = 9001;

  const iso = () => new Date(now()).toISOString();

  // The price, worked out again after the stay or the code changed.
  function price(booking: FakeLodgifyBooking) {
    const nights = Math.round((Date.parse(booking.departure) - Date.parse(booking.arrival)) / 86_400_000);
    const stay = nights * nightlyCents;
    const promotion = state.promotions.find((p) => p.code === booking.promotionCode);
    const promotions = promotion ? Math.round((stay * promotion.percent) / 100) : 0;
    const addons = booking.breakfast ? nights * breakfastCents : 0;
    return { nights, stay, promotions, fees: cleaningCents, taxes: 0, addons, total: stay - promotions + cleaningCents + addons };
  }

  // The booking as GET /v2/reservations/bookings/{id} answers it. Amounts are
  // numbers here; the docs don't say.
  function bookingDto(booking: FakeLodgifyBooking) {
    const p = price(booking);
    const amount = (cents: number) => cents / 100;
    return {
      id: booking.id,
      user_id: 77,
      arrival: booking.arrival,
      departure: booking.departure,
      property_id: rental.id,
      rooms: [{ room_type_id: rental.roomTypeId, guest_breakdown: { adults: 2, children: 0, infants: 0, pets: 0 } }],
      status: booking.status,
      source: "OH",
      created_at: booking.createdAt,
      updated_at: new Date(booking.updatedAt).toISOString(),
      canceled_at: booking.canceledAt,
      is_deleted: booking.isDeleted,
      currency_code: "EUR",
      total_amount: amount(p.total),
      subtotals: {
        stay: amount(p.stay),
        promotions: amount(p.promotions),
        fees: amount(p.fees),
        taxes: amount(p.taxes),
        addons: amount(p.addons),
        vat: 0,
      },
    };
  }

  // The webhook's message, in the shape of Lodgify's "Booking change" object.
  function message(action: string, booking: FakeLodgifyBooking) {
    const p = price(booking);
    const text = (cents: number) => String(cents / 100);
    const amounts = {
      amount: text(p.total),
      total_room_rate_amount: text(p.stay),
      total_fees_amount: text(p.fees + p.addons),
      total_taxes_amount: text(p.taxes),
      total_promotions_amount: text(p.promotions),
    };
    return {
      action,
      booking: {
        type: "Booking",
        id: booking.id,
        date_arrival: `${booking.arrival}T00:00:00`,
        date_departure: `${booking.departure}T00:00:00`,
        date_created: booking.createdAt,
        property_id: rental.id,
        property_name: rental.name,
        status: booking.status,
        add_ons: booking.breakfast ? [{ add_on_id: 1, name: "Breakfast", units: p.nights }] : [],
        currency_code: "EUR",
        source: "OH",
        nights: p.nights,
        promotion_code: booking.promotionCode,
      },
      current_order: { currency_code: "EUR", status: "Agreed", amount_gross: amounts, amount_net: amounts },
      booking_total_amount: text(p.total),
      booking_currency_code: "EUR",
      is_deleted: booking.isDeleted,
    };
  }

  async function send(events: string[], booking: FakeLodgifyBooking) {
    for (const webhook of state.webhooks.filter((w) => events.includes(w.event))) {
      if (state.losingUpdates) {
        state.sent.unshift({ event: webhook.event, result: "lost on purpose" });
        continue;
      }
      const body = JSON.stringify(message(webhook.event, booking));
      const signature = createHmac("sha256", webhook.secret).update(body).digest("hex").toUpperCase();
      try {
        const response = await options.deliver(
          new Request(webhook.url, {
            method: "POST",
            headers: { "content-type": "application/json", "ms-signature": `sha256=${signature}` },
            body,
          }),
        );
        state.sent.unshift({ event: webhook.event, result: String(response.status) });
      } catch (error) {
        state.sent.unshift({ event: webhook.event, result: error instanceof Error ? error.message : "failed" });
      }
    }
  }

  // What the owner does on Lodgify's Pricing page.
  function addPromotion(code: string, percent: number) {
    state.promotions.push({ code, percent });
  }

  // What a guest does on the owner's Lodgify website. A booking paid at once
  // is Booked; one that waits for the owner's answer is Open.
  async function book(input: { code?: string | null; arrival: string; departure: string; breakfast?: boolean; status?: Status }) {
    if (!(Date.parse(input.departure) > Date.parse(input.arrival))) throw new Error("The departure has to be after the arrival.");
    if (input.code && !state.promotions.some((p) => p.code === input.code)) throw new Error(`${input.code} isn't a promotion code here.`);
    const booking: FakeLodgifyBooking = {
      id: nextBookingId++,
      arrival: input.arrival,
      departure: input.departure,
      status: input.status ?? "Booked",
      promotionCode: input.code || null,
      breakfast: input.breakfast ?? false,
      canceledAt: null,
      isDeleted: false,
      createdAt: iso(),
      updatedAt: now(),
    };
    state.bookings.push(booking);
    await send(
      ["booking_new_any_status", ...(booking.status === "Booked" ? ["booking_new_status_booked"] : [])],
      booking,
    );
    return booking;
  }

  // What the owner does to a booking in Lodgify's inbox.
  async function change(id: number, what: LodgifyChange) {
    const booking = state.bookings.find((b) => b.id === id);
    if (!booking) throw new Error("No such booking.");
    if (what === "cancel") {
      booking.status = "Declined";
      booking.canceledAt = iso();
    } else if (what === "book") {
      booking.status = "Booked";
    } else {
      booking.departure = new Date(Date.parse(booking.departure) + 86_400_000).toISOString().slice(0, 10);
    }
    booking.updatedAt = now();
    const statusEvent = { cancel: "booking_status_change_declined", book: "booking_status_change_booked", add_night: null }[what];
    await send(["booking_change", ...(statusEvent ? [statusEvent] : [])], booking);
    return booking;
  }

  // Lodgify's support replaces a key that leaked; the old one stops working.
  function replaceKey() {
    state.apiKey = `fake-lodgify-key-${randomBytes(4).toString("hex")}`;
    return state.apiKey;
  }

  async function api(request: Request, url: URL): Promise<Response> {
    if (request.headers.get("x-apikey") !== state.apiKey) {
      return json({ message: "Unauthorized", code: "NotAuthorized" }, 401);
    }
    const route = `${request.method} ${url.pathname}`;
    if (route === "GET /v2/properties") {
      return json({ count: null, items: [{ id: rental.id, name: rental.name, rooms: [{ id: rental.roomTypeId, name: "Cottage" }] }] });
    }
    if (route === "GET /webhooks/v1/list") return json(state.webhooks.map(({ id, event, url }) => ({ id, event, url })));
    if (route === "POST /webhooks/v1/subscribe") {
      const body = (await request.json()) as { target_url?: string; event?: string };
      if (!body.target_url || !URL.canParse(body.target_url) || !webhookEvents.has(body.event ?? "")) {
        return json({ title: "Bad Request", status: 400 }, 400);
      }
      if (state.webhooks.some((w) => w.url === body.target_url)) return json({ title: "Conflict", status: 409 }, 409);
      const webhook = { id: randomUUID(), event: body.event ?? "", url: body.target_url, secret: randomBytes(24).toString("hex") };
      state.webhooks.push(webhook);
      return json({ id: webhook.id, secret: webhook.secret }, 201);
    }
    if (route === "DELETE /webhooks/v1/unsubscribe") {
      const { id } = (await request.json()) as { id?: string };
      if (!state.webhooks.some((w) => w.id === id)) return json({ message: "Not found", code: "NotFound" }, 404);
      state.webhooks = state.webhooks.filter((w) => w.id !== id);
      return new Response(null, { status: 200 });
    }
    if (route === "GET /v2/reservations/bookings") {
      const since = Date.parse(url.searchParams.get("updatedSince") ?? "1970-01-01T00:00:00Z");
      const page = Number(url.searchParams.get("page") ?? 1);
      const size = Number(url.searchParams.get("size") ?? 50);
      const trash = url.searchParams.get("trash") ?? "False";
      const changed = state.bookings
        .filter((b) => b.updatedAt >= since && (trash === "All" || String(b.isDeleted) === trash.toLowerCase()))
        .sort((a, b) => a.updatedAt - b.updatedAt);
      return json({ count: null, items: changed.slice((page - 1) * size, page * size).map(bookingDto) });
    }
    const bookingRoute = /^GET \/v2\/reservations\/bookings\/(\d+)$/.exec(route);
    if (bookingRoute) {
      const booking = state.bookings.find((b) => b.id === Number(bookingRoute[1]));
      return booking ? json(bookingDto(booking)) : json({ message: "Not found", code: "NotFound" }, 404);
    }
    return json({ message: "No such call.", code: "NotFound" }, 404);
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    try {
      if (url.pathname.startsWith("/v2/") || url.pathname.startsWith("/webhooks/")) return await api(request, url);
      if (route === "GET /") return html(controlPage());
      const form = request.method === "POST" ? await request.formData() : null;
      const field = (name: string) => String(form?.get(name) ?? "").trim();
      if (route === "POST /promotions") addPromotion(field("code"), Number(field("percent")));
      else if (route === "POST /book") {
        await book({ code: field("code"), arrival: field("arrival"), departure: field("departure"), breakfast: field("breakfast") === "on" });
      } else if (route === "POST /lose-updates") state.losingUpdates = !state.losingUpdates;
      else if (route === "POST /replace-key") replaceKey();
      else {
        const changeRoute = /^POST \/bookings\/(\d+)\/(cancel|add_night|book)$/.exec(route);
        if (!changeRoute) return new Response("Not found", { status: 404 });
        await change(Number(changeRoute[1]), changeRoute[2] as LodgifyChange);
      }
      return new Response(null, { status: 302, headers: { location: "/" } });
    } catch (error) {
      const text = error instanceof Error ? error.message : "Something went wrong.";
      return html(page(`<p>${escape(text)}</p><p><a href="/">Back</a></p>`), 400);
    }
  }

  function controlPage() {
    const today = new Date(now());
    const dayFrom = (offset: number) => new Date(today.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    const promotionRows = state.promotions.map((p) => `<li>${escape(p.code)}: ${p.percent}% off</li>`).join("");
    const bookingRows = state.bookings
      .map((b) => {
        const p = price(b);
        const buttons = (["cancel", "add_night", "book"] as const)
          .map((what) => `<form method="post" action="/bookings/${b.id}/${what}"><button>${what.replace("_", " ")}</button></form>`)
          .join(" ");
        return `<tr><td>${b.id}</td><td>${escape(b.promotionCode ?? "–")}</td><td>${b.arrival} → ${b.departure}</td><td>${(p.total / 100).toFixed(2)}</td><td>${b.status}</td><td>${buttons}</td></tr>`;
      })
      .join("");
    const sentRows = state.sent
      .slice(0, 10)
      .map((s) => `<li>${escape(s.event)}: ${escape(s.result)}</li>`)
      .join("");
    return page(`
      <p>API key to paste into Creator Links: <code>${escape(state.apiKey)}</code>
        <form method="post" action="/replace-key"><button>Replace the key</button></form></p>
      <p>Creator Links has ${state.webhooks.length} webhooks here.</p>
      <h2>Promotion codes (made by hand)</h2>
      <ul>${promotionRows}</ul>
      <form method="post" action="/promotions">
        <label>Code <input name="code" required></label> <label>% off <input name="percent" value="10" size="3"></label>
        <button>Add promotion</button>
      </form>
      <h2>Book like a guest</h2>
      <form method="post" action="/book">
        <label>Promotion code <input name="code"></label>
        <label>Arrival <input name="arrival" type="date" value="${dayFrom(30)}"></label>
        <label>Departure <input name="departure" type="date" value="${dayFrom(33)}"></label>
        <label><input name="breakfast" type="checkbox"> Breakfast</label>
        <button>Book</button>
      </form>
      <h2>Bookings</h2>
      <table><tr><th>Id</th><th>Code</th><th>Stay</th><th>Total</th><th>Status</th><th></th></tr>${bookingRows}</table>
      <h2>Webhooks sent</h2>
      <form method="post" action="/lose-updates"><button>${state.losingUpdates ? "Stop losing webhooks" : "Lose the next webhooks"}</button></form>
      <ul>${sentRows}</ul>`);
  }

  return { handle, state, rental, addPromotion, book, change, replaceKey };
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

function html(body: string, status = 200) {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

function page(body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pretend Lodgify</title><style>
body { font-family: system-ui, sans-serif; max-width: 960px; margin: 24px auto; padding: 0 16px; line-height: 1.5; }
table { border-collapse: collapse; width: 100%; } th, td { text-align: left; padding: 4px 8px; border-bottom: 1px solid #ddd; }
form { display: inline; } label { margin-right: 8px; }
</style></head><body><h1>Pretend Lodgify: Seaside Cottage</h1>${body}</body></html>`;
}

function escape(text: string) {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
