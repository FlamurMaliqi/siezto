import { getDb } from "@/db";
import { bookingSystems, isBookingSystem } from "@/lib/booking-systems";
import { takeInEvent } from "@/server/connections";

// Where booking systems send booking updates. It's public: each message is
// checked against the booking system's signature instead of the admin
// password. Anything but a 2xx answer makes the booking system send it again.
export async function POST(request: Request, { params }: { params: Promise<{ system: string }> }) {
  const { system } = await params;
  if (!isBookingSystem(system)) return text("Unknown booking system.", 404);
  const connector = bookingSystems[system].connector();
  if (!connector) return text("This booking system isn't set up here.", 404);

  const event = await connector.readEvent(request);
  if (!event) return text("The signature is wrong or too old.", 401);
  await takeInEvent(await getDb(), system, event);
  return text("Taken in.", 200);
}

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}
