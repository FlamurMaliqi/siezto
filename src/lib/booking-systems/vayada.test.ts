import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pretendVayada } from "@/dev/pretend-vayada";
import { fakeVayadaApp } from "@/dev/fake-vayada";
import { BookingSystemError } from "./connector";
import { createVayadaConnector } from "./vayada";

const settings = {
  apiUrl: "https://api.vayada.test",
  adminUrl: "https://admin.vayada.test/",
  ...fakeVayadaApp,
};

function signed(body: object, options: { secret?: string; at?: number } = {}) {
  const text = JSON.stringify(body);
  const time = Math.floor((options.at ?? Date.now()) / 1000);
  const signature = createHmac("sha256", options.secret ?? fakeVayadaApp.webhookSecret)
    .update(`${time}.${text}`)
    .digest("hex");
  return new Request("https://siezto.test/webhooks/vayada", {
    method: "POST",
    headers: { "vayada-signature": `t=${time},v1=${signature}` },
    body: text,
  });
}

const booking = {
  bookingId: "b-1",
  reference: "VAY-8F3K2",
  version: 3,
  status: "cancelled",
  promoCode: "MIA10",
  promoCodeId: "p-1",
  checkIn: "2026-12-01",
  checkOut: "2026-12-04",
  roomCount: 1,
  currency: "EUR",
  totalAmount: "420.00",
  extrasAmount: "30.00",
  discountAmount: "46.67",
};

describe("approval", () => {
  it("sends the hotel to Vayada's approval page with a PKCE challenge", () => {
    const { url, verifier } = createVayadaConnector(settings).approvalUrl({
      state: "s-1",
      returnUrl: "https://siezto.test/admin/connect/vayada",
    });
    const link = new URL(url);

    expect(link.origin + link.pathname).toBe("https://admin.vayada.test/partner/oauth/authorize");
    expect(Object.fromEntries(link.searchParams)).toEqual({
      response_type: "code",
      client_id: "creator-links-dev",
      redirect_uri: "https://siezto.test/admin/connect/vayada",
      scope: "promo_codes bookings",
      state: "s-1",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
  });

  it("turns the approval into credentials and learns which hotel it is", async () => {
    const { fake, connector } = pretendVayada();
    const returnUrl = "https://siezto.test/admin/connect/vayada";
    const { url, verifier } = connector.approvalUrl({ state: "s-1", returnUrl });
    const back = new URL(fake.approve(url));

    const { hotel, credentials } = await connector.finishApproval({
      code: back.searchParams.get("code") ?? "",
      verifier,
      returnUrl,
    });
    expect(back.searchParams.get("state")).toBe("s-1");
    expect(hotel).toEqual({ externalHotelId: "hotel-alpina", name: "Hotel Alpina", bookingPageUrl: "https://alpina.vayada.test" });
    expect(JSON.parse(credentials)).toMatchObject({ accessToken: expect.any(String), refreshToken: expect.any(String) });
  });

  it("refuses an approval with the wrong verifier", async () => {
    const { fake, connector } = pretendVayada();
    const returnUrl = "https://siezto.test/admin/connect/vayada";
    const { url } = connector.approvalUrl({ state: "s-1", returnUrl });
    const code = new URL(fake.approve(url)).searchParams.get("code") ?? "";

    await expect(connector.finishApproval({ code, verifier: "someone-else", returnUrl })).rejects.toThrow(
      "Vayada refused Siezto for this hotel. Connect it again.",
    );
  });
});

describe("booking updates", () => {
  const connector = createVayadaConnector(settings);

  it("reads a signed update", async () => {
    const event = await connector.readEvent(signed({ id: "e-1", type: "booking.cancelled", hotelId: "h-1", booking }));

    expect(event).toEqual({
      type: "booking",
      eventId: "e-1",
      externalHotelId: "h-1",
      booking: {
        bookingId: "b-1",
        reference: "VAY-8F3K2",
        version: 3,
        status: "cancelled",
        code: "MIA10",
        checkIn: "2026-12-01",
        checkOut: "2026-12-04",
        currency: "EUR",
        amountCents: 42000,
        extrasCents: 3000,
      },
    });
  });

  it("reads a disconnect, and skips what it doesn't use", async () => {
    expect(await connector.readEvent(signed({ id: "e-2", type: "connection.revoked", hotelId: "h-1" }))).toEqual({
      type: "disconnected",
      eventId: "e-2",
      externalHotelId: "h-1",
    });
    expect(await connector.readEvent(signed({ id: "e-3", type: "hotel.renamed", hotelId: "h-1" }))).toEqual({
      type: "other",
    });
  });

  it("refuses an update with the wrong signature, or one older than 5 minutes", async () => {
    const event = { id: "e-1", type: "booking.cancelled", hotelId: "h-1", booking };

    expect(await connector.readEvent(signed(event, { secret: "someone-else" }))).toBeNull();
    expect(await connector.readEvent(signed(event, { at: Date.now() - 6 * 60 * 1000 }))).toBeNull();
    expect(
      await connector.readEvent(
        new Request("https://siezto.test/webhooks/vayada", { method: "POST", body: JSON.stringify(event) }),
      ),
    ).toBeNull();
  });

  it("refuses every update while it has no webhook secret", async () => {
    const withoutSecret = createVayadaConnector({ ...settings, webhookSecret: undefined });
    const event = { id: "e-1", type: "booking.cancelled", hotelId: "h-1", booking };

    expect(await withoutSecret.readEvent(signed(event))).toBeNull();
    expect(await withoutSecret.readEvent(signed(event, { secret: "" }))).toBeNull();
  });

  it("doesn't take a booking it can't read", async () => {
    const event = { id: "e-1", type: "booking.confirmed", hotelId: "h-1", booking: { ...booking, totalAmount: 420 } };

    await expect(connector.readEvent(signed(event))).rejects.toBeInstanceOf(BookingSystemError);
  });
});

it("says so when Vayada can't be reached", async () => {
  const connector = createVayadaConnector({
    ...settings,
    fetch: () => Promise.reject(new TypeError("fetch failed")),
  });
  const session = {
    credentials: JSON.stringify({ accessToken: "a", refreshToken: "r", expiresAt: Date.now() + 3_600_000 }),
    save: async () => {},
  };

  await expect(connector.retireCode(session, "p-1")).rejects.toThrow("Couldn't reach Vayada. Try again in a moment.");
});
