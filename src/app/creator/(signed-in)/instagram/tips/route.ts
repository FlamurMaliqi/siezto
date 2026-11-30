import type { NextRequest } from "next/server";
import { InputError } from "@/server/errors";
import { setTips } from "@/server/instagram";
import { creatorFromRequest, fromThisSite, readForm, refused, seeOther } from "../../../session";

// The signed-in creator's tips for one of their hotels.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await creatorFromRequest(request);
  if (!signedIn) return seeOther("/creator/sign-in");
  const field = await readForm(request);
  try {
    await setTips(signedIn.db, signedIn.creator.id, field("hotelId"), field("tips"));
  } catch (error) {
    if (error instanceof InputError) return seeOther("/creator/instagram", error.message);
    throw error;
  }
  return seeOther("/creator/instagram?saved=1");
}
