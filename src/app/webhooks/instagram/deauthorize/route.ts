import { getDb } from "@/db";
import { instagramFromEnv } from "@/lib/instagram";
import { receiveDeauthorize } from "@/server/instagram-webhook";

// Meta's deauthorize callback, set in the App Dashboard's business login settings.
export async function POST(request: Request) {
  const instagram = instagramFromEnv();
  if (!instagram) return new Response("Instagram isn't set up here.", { status: 404 });
  return receiveDeauthorize(await getDb(), request, instagram);
}
