import type { NextRequest } from "next/server";
import { BookingSystemError, connectorFor, connectsWithKey } from "@/lib/booking-systems";
import { connectWithKey, sendCodes, startConnecting } from "@/server/connections";
import { InputError } from "@/server/errors";
import { hotelConnectReturnUrl, hotelWebhookUrl } from "@/server/public-url";
import { fromThisSite, hotelFromRequest, readForm, refused, seeOther } from "../../../session";

// Connects the hotel's booking system: with the key the hotel pasted, or by
// sending it to the booking system's page to approve Creator Links.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await hotelFromRequest(request);
  if (!signedIn) return seeOther("/hotel/sign-in");
  const { db, hotel } = signedIn;
  const back = "/hotel/bookings";
  const connector = connectorFor(hotel.bookingSystem);
  if (!connector) return seeOther(back, "We can't connect to your booking system yet.");

  try {
    if (!connectsWithKey(connector)) {
      const url = await startConnecting(db, connector, {
        hotelId: hotel.id,
        returnUrl: await hotelConnectReturnUrl(hotel.bookingSystem),
      });
      return seeOther(url);
    }
    const field = await readForm(request);
    const values = Object.fromEntries(connector.key.fields.map(({ name }) => [name, field(name)]));
    await connectWithKey(db, hotel.bookingSystem, connector, {
      hotelId: hotel.id,
      values,
      webhookUrl: await hotelWebhookUrl(hotel.bookingSystem, hotel.id),
    });
    const problems = await sendCodes(db, connector, hotel.id);
    if (problems.length > 0) return seeOther(back, `Connected, but: ${problems.join(" ")}`);
  } catch (error) {
    if (error instanceof InputError || error instanceof BookingSystemError) return seeOther(back, error.message);
    throw error;
  }
  return seeOther(back);
}
