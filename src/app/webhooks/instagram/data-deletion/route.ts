import { getDb } from "@/db";
import { instagramFromEnv } from "@/lib/instagram";
import { receiveDataDeletion } from "@/server/instagram-webhook";
import { publicBaseUrl } from "@/server/public-url";

// Meta's data-deletion callback, set in the App Dashboard's business login settings.
export async function POST(request: Request) {
  const instagram = instagramFromEnv();
  if (!instagram) return new Response("Instagram isn't set up here.", { status: 404 });
  return receiveDataDeletion(await getDb(), request, instagram, await publicBaseUrl());
}
