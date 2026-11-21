import type { NextRequest } from "next/server";
import { normalizeEmail } from "@/server/hotel-sign-in";
import { setCheckEmail } from "@/server/hotels";
import { fromThisSite, hotelFromRequest, readForm, refused, seeOther } from "../../../session";

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await hotelFromRequest(request);
  if (!signedIn) return seeOther("/hotel/sign-in");
  const field = await readForm(request);
  const email = normalizeEmail(field("checkEmail"));
  if (!email) return seeOther("/hotel/check", "Check the email address.");
  await setCheckEmail(signedIn.db, signedIn.hotel.id, email);
  return seeOther("/hotel/perk");
}
