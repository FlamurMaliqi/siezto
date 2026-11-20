import { getDb } from "@/db";
import { connectorFor, isBookingSystem } from "@/lib/booking-systems";
import { takeInHotelMessage } from "@/server/connections";

// A hotel's own address for its booking system's updates, used by booking
// systems the hotel connects with a pasted key. It's public: each message is
// checked with the hotel's own credentials instead of the admin password.
// Anything but a 2xx answer makes the booking system send it again.
export async function POST(request: Request, { params }: { params: Promise<{ system: string; hotel: string }> }) {
  const { system, hotel } = await params;
  if (!isBookingSystem(system)) return text("Unknown booking system.", 404);
  const connector = connectorFor(system);
  if (!connector) return text("This booking system isn't set up here.", 404);

  const result = await takeInHotelMessage(await getDb(), system, connector, hotel, request);
  // 410 tells the booking system to stop sending to this address.
  if (result === "not connected") return text("This hotel isn't connected.", 410);
  if (result === "refused") return text("The signature is wrong.", 401);
  return text("Taken in.", 200);
}

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}
