import type { NextRequest } from "next/server";
import { BookingSystemError, bookingSystems, connectorFor, connectsWithKey, isBookingSystem } from "@/lib/booking-systems";
import { completeConnection, sendCodes, takeConnectRequest } from "@/server/connections";
import { InputError } from "@/server/errors";
import { hotelConnectReturnUrl } from "@/server/public-url";
import { hotelFromRequest, seeOther } from "../../session";

// Where the booking system sends the hotel back after it approved Creator
// Links on the hotel's own setup pages, or didn't. Like the admin's
// /admin/connect/<system>, but only for the signed-in hotel's own approval.
export async function GET(request: NextRequest, { params }: { params: Promise<{ system: string }> }) {
  const { system } = await params;
  const signedIn = await hotelFromRequest(request);
  if (!signedIn) return seeOther("/hotel/sign-in");
  const back = "/hotel/bookings";
  const connector = connectorFor(system);
  if (!isBookingSystem(system) || !connector || connectsWithKey(connector)) return seeOther(back, "Unknown booking system.");

  const { db } = signedIn;
  const query = request.nextUrl.searchParams;
  const connectRequest = await takeConnectRequest(db, query.get("state") ?? "");
  if (!connectRequest || connectRequest.hotelId !== signedIn.hotel.id) {
    return seeOther(back, "This approval is too old or was already used. Click Connect again.");
  }
  const code = query.get("code");
  if (!code) return seeOther(back, `You didn't approve Creator Links in ${bookingSystems[system].label}.`);

  try {
    await completeConnection(db, system, connector, {
      request: connectRequest,
      code,
      returnUrl: await hotelConnectReturnUrl(system),
    });
    const problems = await sendCodes(db, connector, connectRequest.hotelId);
    if (problems.length > 0) return seeOther(back, `Connected, but: ${problems.join(" ")}`);
  } catch (error) {
    if (error instanceof InputError || error instanceof BookingSystemError) return seeOther(back, error.message);
    throw error;
  }
  return seeOther(back);
}
