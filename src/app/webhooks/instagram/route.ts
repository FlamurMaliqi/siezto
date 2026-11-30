import { after, type NextRequest } from "next/server";
import { getDb } from "@/db";
import { receiveWebhook } from "@/server/instagram-webhook";
import { botFromEnv } from "@/server/instagram-setup";
import { publicBaseUrl } from "@/server/public-url";

// Where Instagram sends creators' comments and messages
// (src/server/instagram-webhook.ts). GET is Meta's check of the address.
export async function GET(request: NextRequest) {
  const bot = botFromEnv("");
  if (!bot) return text("Instagram isn't set up here.", 404);
  const params = request.nextUrl.searchParams;
  if (params.get("hub.mode") !== "subscribe" || !bot.instagram.checkVerifyToken(params.get("hub.verify_token"))) {
    return text("The verify token is wrong.", 403);
  }
  return text(params.get("hub.challenge") ?? "", 200);
}

export async function POST(request: Request) {
  const bot = botFromEnv(await publicBaseUrl());
  if (!bot) return text("Instagram isn't set up here.", 404);
  return receiveWebhook(await getDb(), request, { instagram: bot.instagram, bot, later: after });
}

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}
