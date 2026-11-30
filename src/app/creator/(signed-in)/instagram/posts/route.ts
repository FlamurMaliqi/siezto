import type { NextRequest } from "next/server";
import { InputError } from "@/server/errors";
import { setPostHotel } from "@/server/instagram";
import { creatorFromRequest, fromThisSite, readForm, refused, seeOther } from "../../../session";

// The creator fixes the hotel one of their posts shows. The fix sticks.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await creatorFromRequest(request);
  if (!signedIn) return seeOther("/creator/sign-in");
  const field = await readForm(request);
  try {
    await setPostHotel(signedIn.db, signedIn.creator.id, field("postId"), field("hotelId") || null);
  } catch (error) {
    if (error instanceof InputError) return seeOther("/creator/instagram", error.message);
    throw error;
  }
  return seeOther("/creator/instagram?saved=1");
}
