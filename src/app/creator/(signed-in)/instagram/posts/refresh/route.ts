import type { NextRequest } from "next/server";
import { InstagramError, instagramFromEnv } from "@/lib/instagram";
import { syncPosts } from "@/server/instagram";
import { creatorFromRequest, fromThisSite, refused, seeOther } from "../../../../session";

// Fetches the signed-in creator's latest posts from Instagram.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const signedIn = await creatorFromRequest(request);
  if (!signedIn) return seeOther("/creator/sign-in");
  const instagram = instagramFromEnv();
  if (!instagram) return seeOther("/creator/instagram", "Instagram isn't set up on Creator Links yet.");
  try {
    await syncPosts(signedIn.db, instagram, signedIn.creator.id);
  } catch (error) {
    if (error instanceof InstagramError) return seeOther("/creator/instagram", error.message);
    throw error;
  }
  return seeOther("/creator/instagram");
}
