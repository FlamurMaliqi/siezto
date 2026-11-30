import type { NextRequest } from "next/server";
import { InputError } from "@/server/errors";
import { setAssistantOn } from "@/server/instagram";
import { creatorFromRequest, fromThisSite, readForm, refused, seeOther } from "../../../session";

// Turns the signed-in creator's assistant on or off.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await creatorFromRequest(request);
  if (!signedIn) return seeOther("/creator/sign-in");
  const field = await readForm(request);
  try {
    await setAssistantOn(signedIn.db, signedIn.creator.id, field("on") === "on");
  } catch (error) {
    if (error instanceof InputError) return seeOther("/creator/instagram", error.message);
    throw error;
  }
  return seeOther("/creator/instagram");
}
