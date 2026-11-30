import { type NextRequest, NextResponse } from "next/server";
import { instagramFromEnv } from "@/lib/instagram";
import { startInstagramConnect } from "@/server/instagram";
import { publicBaseUrl } from "@/server/public-url";
import { creatorFromRequest, fromThisSite, refused, seeOther } from "../../../session";

// "Connect Instagram": off to Instagram's own sign-in, which sends the
// creator back to /creator/instagram/connected.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await creatorFromRequest(request);
  if (!signedIn) return seeOther("/creator/sign-in");
  const instagram = instagramFromEnv();
  if (!instagram) return seeOther("/creator/instagram", "Instagram isn't set up on Creator Links yet.");
  const url = await startInstagramConnect(signedIn.db, instagram, {
    creatorId: signedIn.creator.id,
    redirectUri: `${await publicBaseUrl()}/creator/instagram/connected`,
  });
  return new NextResponse(null, { status: 303, headers: { location: url, "cache-control": "no-store" } });
}
