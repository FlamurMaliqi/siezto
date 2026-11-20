import { describe, expect, it } from "vitest";
import { createFakeHostaway, fakeHostawayAccount } from "@/dev/fake-hostaway";
import { bookingSystems, connectorFor, connectsWithKey, makesCodes, type Session } from ".";
import { createHostawayConnector } from "./hostaway";

function pretend() {
  const clock = { now: Date.parse("2026-11-20T10:00:00Z") };
  const fake = createFakeHostaway({ now: () => clock.now, deliver: async () => new Response(null, { status: 200 }) });
  const connector = createHostawayConnector({
    apiUrl: "https://api.hostaway.test",
    fetch: (url, init) => fake.handle(new Request(url, init)),
    now: () => clock.now,
    wait: async (ms) => {
      clock.now += ms;
    },
  });
  return { fake, connector };
}

async function connected() {
  const { fake, connector } = pretend();
  const { credentials } = await connector.connectWithKey({
    values: fakeHostawayAccount,
    webhookUrl: "https://creator-links.test/webhooks/hostaway/h-1",
  });
  const session: Session = { credentials, save: async () => {} };
  const { login, password } = JSON.parse(credentials);
  const webhook = (body: object) =>
    new Request("https://creator-links.test/webhooks/hostaway/h-1", {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${login}:${password}`).toString("base64")}` },
      body: JSON.stringify(body),
    });
  return { fake, connector, session, webhook };
}

it("is a booking system the hotel connects with a key, and makes its codes by hand", () => {
  const connector = connectorFor("hostaway");
  expect(connector && connectsWithKey(connector)).toBe(true);
  expect(connector && makesCodes(connector)).toBe(false);
});

it("opens the booking page as it is, since the guest types the code at checkout", () => {
  expect(bookingSystems.hostaway.bookingLink("https://seaside.holidayfuture.com")).toBe("https://seaside.holidayfuture.com");
});

describe("webhooks", () => {
  it("are refused without the hotel's session", async () => {
    const { connector, webhook } = await connected();
    expect(await connector.readEvent(webhook({ event: "reservation.created", objectId: 1 }))).toBeNull();
  });

  it("other than for reservations change nothing", async () => {
    const { connector, session, webhook } = await connected();
    expect(await connector.readEvent(webhook({ event: "message.received", objectId: 7 }), session)).toEqual({ type: "other" });
    expect(await connector.readEvent(webhook({ hello: "there" }), session)).toEqual({ type: "other" });
  });

  it("wait until a booking on the booking website is paid", async () => {
    const { fake, connector, session, webhook } = await connected();
    fake.addCoupon("MIA10", 10);
    const reservation = await fake.book({ arrivalDate: "2026-12-01", departureDate: "2026-12-04", coupon: "MIA10" });
    reservation.status = "awaitingPayment";

    expect(await connector.readEvent(webhook({ event: "reservation.created", data: reservation }), session)).toEqual({
      type: "other",
    });
    reservation.status = "new";
    expect(await connector.readEvent(webhook({ event: "reservation.updated", data: reservation }), session)).toMatchObject({
      type: "booking",
      booking: { bookingId: String(reservation.id), status: "confirmed", code: "MIA10" },
    });
  });

  it("take IDs sent as text", async () => {
    const { fake, connector, session, webhook } = await connected();
    const reservation = await fake.book({ arrivalDate: "2026-12-01", departureDate: "2026-12-04" });

    expect(
      await connector.readEvent(webhook({ event: "reservation.updated", objectId: String(reservation.id) }), session),
    ).toMatchObject({ type: "booking", booking: { bookingId: String(reservation.id) } });
  });
});
