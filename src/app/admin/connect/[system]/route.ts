import { redirect } from "next/navigation";
import { getDb } from "@/db";
import { BookingSystemError, bookingSystems, connectorFor, connectsWithKey, isBookingSystem } from "@/lib/booking-systems";
import { completeConnection, sendCodes, takeConnectRequest } from "@/server/connections";
import { InputError } from "@/server/errors";
import { connectReturnUrl } from "@/server/public-url";

// Where the booking system sends the hotel back after it approved Creator
// Links, or didn't. Then the hotel's codes are made there.
export async function GET(request: Request, { params }: { params: Promise<{ system: string }> }) {
  const { system } = await params;
  const query = new URL(request.url).searchParams;
  const connector = connectorFor(system);
  if (!isBookingSystem(system) || !connector || connectsWithKey(connector)) {
    redirect(withError("/admin/hotels", "Unknown booking system."));
  }

  const db = await getDb();
  const connectRequest = await takeConnectRequest(db, query.get("state") ?? "");
  if (!connectRequest) redirect(withError("/admin/hotels", "This approval is too old or was already used. Click Connect again."));
  const back = `/admin/hotels/${connectRequest.hotelId}`;
  const code = query.get("code");
  const label = bookingSystems[system].label;
  if (!code) redirect(withError(back, `The hotel didn't approve Creator Links in ${label}.`));

  let problem: string | null = null;
  try {
    await completeConnection(db, system, connector, {
      request: connectRequest,
      code,
      returnUrl: await connectReturnUrl(system),
    });
    const problems = await sendCodes(db, connector, connectRequest.hotelId);
    if (problems.length > 0) problem = `Connected, but: ${problems.join(" ")}`;
  } catch (error) {
    if (!(error instanceof InputError || error instanceof BookingSystemError)) throw error;
    problem = error.message;
  }
  redirect(problem ? withError(back, problem) : back);
}

function withError(path: string, message: string) {
  return `${path}?error=${encodeURIComponent(message)}`;
}
