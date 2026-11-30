import type { NextRequest } from "next/server";
import { InputError } from "@/server/errors";
import { saveBookingSystem } from "@/server/hotel-setup";
import { readNewWebsiteLater } from "@/server/read-facts-later";
import { fromThisSite, hotelFromRequest, readForm, refused, seeOther } from "../../../session";

// Saves the hotel's website and booking system: "none" is one that isn't on
// the list. The found fields are what the finder found.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await hotelFromRequest(request);
  if (!signedIn) return seeOther("/hotel/sign-in");
  const field = await readForm(request);
  const engineOrNone = (name: string) => (field(name) === "none" || field(name) === "" ? null : field(name));
  const website = field("website").trim().slice(0, 300) || null;
  try {
    await saveBookingSystem(signedIn.db, signedIn.hotel.id, {
      website,
      engine: engineOrNone("engine"),
      found: field("foundEngine")
        ? { engine: engineOrNone("foundEngine"), page: field("page") || null, pageWithCode: field("pageWithCode") || null }
        : null,
    });
  } catch (error) {
    if (error instanceof InputError) return seeOther("/hotel/website", error.message);
    throw error;
  }
  // The fact sheet is read from the website in the background (CRE-22).
  await readNewWebsiteLater(signedIn.db, signedIn.hotel.id, signedIn.hotel.website);
  return seeOther("/hotel/bookings");
}
