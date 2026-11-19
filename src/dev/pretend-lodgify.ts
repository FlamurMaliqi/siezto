import { createLodgifyConnector } from "@/lib/booking-systems/lodgify";
import { createFakeLodgify } from "./fake-lodgify";

// For tests: the real Lodgify connector, talking to a pretend Lodgify, with a
// clock the test can move. Webhooks go to `takeIn` with the hotel id from
// their address, or wait in `held` while `hold` is on, so a test can send
// them late or out of order.
export function pretendLodgify(takeIn: (hotelId: string, request: Request) => Promise<string> = async () => "taken") {
  const clock = { now: Date.now() };
  const now = () => clock.now;
  const updates = { hold: false, held: [] as Request[] };

  // The address is .../webhooks/lodgify/<hotel id>?event=...
  const deliver = async (request: Request) => {
    const hotelId = new URL(request.url).pathname.split("/").at(-1) ?? "";
    const result = await takeIn(hotelId, request);
    return new Response(result, { status: result === "taken" ? 200 : 401 });
  };
  const fake = createFakeLodgify({
    now,
    deliver: async (request) => {
      if (!updates.hold) return deliver(request);
      updates.held.push(request);
      return new Response(null, { status: 200 });
    },
  });
  const connector = createLodgifyConnector({
    apiUrl: "https://api.lodgify.test",
    now,
    fetch: (url, init) => fake.handle(new Request(url, init)),
  });

  return { fake, connector, clock, updates, deliver: (request: Request) => deliver(request.clone()) };
}
