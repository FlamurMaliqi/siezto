import type { NextRequest } from "next/server";
import { setPerkPage } from "@/server/hotels";
import { fromThisSite, hotelFromRequest, readForm, refused, seeOther } from "../../../session";

// The perk itself, like "Free breakfast", stays as agreed with Creator Links.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await hotelFromRequest(request);
  if (!signedIn) return seeOther("/hotel/sign-in");
  const field = await readForm(request);
  await setPerkPage(signedIn.db, signedIn.hotel.id, { perkPage: field("perkPage") === "on", perk: signedIn.hotel.perk });
  return seeOther("/hotel?done=1");
}
