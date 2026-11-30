import type { NextRequest } from "next/server";
import { InstagramError, instagramFromEnv } from "@/lib/instagram";
import { InputError } from "@/server/errors";
import { finishInstagramConnect } from "@/server/instagram";
import { publicBaseUrl } from "@/server/public-url";
import { creatorFromRequest, seeOther } from "../../../session";

// Where Instagram sends the creator back after they approved Creator Links,
// or cancelled. It's a link from Instagram, not a form: the state in it
// proves it's the answer to this creator's own "Connect Instagram".
export async function GET(request: NextRequest) {
  const signedIn = await creatorFromRequest(request);
  if (!signedIn) return seeOther("/creator/sign-in");
  const instagram = instagramFromEnv();
  if (!instagram) return seeOther("/creator/instagram", "Instagram isn't set up on Creator Links yet.");
  const params = request.nextUrl.searchParams;
  if (params.get("error")) {
    return seeOther("/creator/instagram", "Instagram wasn't connected: you didn't allow it. Try again whenever you like.");
  }
  try {
    await finishInstagramConnect(signedIn.db, instagram, {
      creatorId: signedIn.creator.id,
      state: params.get("state") ?? "",
      code: params.get("code") ?? "",
      redirectUri: `${await publicBaseUrl()}/creator/instagram/connected`,
    });
  } catch (error) {
    if (error instanceof InputError || error instanceof InstagramError) return seeOther("/creator/instagram", error.message);
    throw error;
  }
  return seeOther("/creator/instagram?saved=1");
}
