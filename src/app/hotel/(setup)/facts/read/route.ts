import type { NextRequest } from "next/server";
import { factReaderFromEnv } from "@/lib/hotel-facts";
import { readFactsLater } from "@/server/read-facts-later";
import { fromThisSite, hotelFromRequest, refused, seeOther } from "../../../session";

// "Read the website again": the read runs after the response, and the facts
// page says so until it's done.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await hotelFromRequest(request);
  if (!signedIn) return seeOther("/hotel/sign-in");
  if (!signedIn.hotel.website) return seeOther("/hotel/facts", "Add your website in step 1 first.");
  if (!factReaderFromEnv()) return seeOther("/hotel/facts", "Reading websites isn't switched on yet. Add facts yourself in the meantime.");
  // A read that's already going on carries on.
  await readFactsLater(signedIn.db, signedIn.hotel.id);
  return seeOther("/hotel/facts");
}
