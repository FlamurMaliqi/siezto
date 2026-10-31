import type { BookingSystemEvent } from "@/lib/booking-systems";
import { createVayadaConnector } from "@/lib/booking-systems/vayada";
import { createFakeVayada, fakeVayadaApp } from "./fake-vayada";

// For tests: the real Vayada connector, talking to a pretend Vayada, with a
// clock the test can move. Booking updates go to `takeIn`, or wait in `held`
// while `hold` is on, so a test can send them late or out of order.
export function pretendVayada(takeIn: (event: BookingSystemEvent) => Promise<void> = async () => {}) {
  const clock = { now: Date.now() };
  const now = () => clock.now;
  const updates = { hold: false, held: [] as Request[] };

  const deliver = async (request: Request) => {
    const event = await connector.readEvent(request);
    if (!event) return new Response(null, { status: 401 });
    await takeIn(event);
    return new Response(null, { status: 200 });
  };
  const fake = createFakeVayada({
    baseUrl: "https://alpina.vayada.test",
    webhookUrl: "https://creator-links.test/webhooks/vayada",
    pageSize: 2,
    now,
    deliver: async (request) => {
      if (!updates.hold) return deliver(request);
      updates.held.push(request);
      return new Response(null, { status: 200 });
    },
  });
  const connector = createVayadaConnector({
    apiUrl: "https://api.vayada.test",
    adminUrl: "https://admin.vayada.test",
    ...fakeVayadaApp,
    now,
    fetch: (url, init) => fake.handle(new Request(url, init)),
  });

  return { fake, connector, clock, updates, deliver: (request: Request) => deliver(request.clone()) };
}
