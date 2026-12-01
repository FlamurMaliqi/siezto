import type { NextRequest } from "next/server";
import { instagramFromEnv } from "@/lib/instagram";
import { disconnectInstagram } from "@/server/instagram";
import { creatorFromRequest, fromThisSite, refused, seeOther } from "../../../session";

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await creatorFromRequest(request);
  if (!signedIn) return seeOther("/creator/sign-in");
  await disconnectInstagram(signedIn.db, signedIn.creator.id, instagramFromEnv());
  return seeOther("/creator/instagram");
}
