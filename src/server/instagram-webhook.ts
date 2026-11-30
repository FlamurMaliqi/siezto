import type { Db } from "@/db";
import { type Instagram, readWebhook } from "@/lib/instagram";
import { answerMessage, type BotDeps, takeInEvents } from "./instagram-bot";
import { deleteInstagramData, instagramRemoved } from "./instagram";

// Instagram's webhook (/webhooks/instagram). It's public: each message is
// checked against Meta's signature instead. It keeps what's new and answers
// at once, as Meta asks; the assistant works after the answer went out,
// through `later` (Next.js's after()). Meta sends a message again when the
// answer isn't 200, and keeps no event ids, so a message or comment that
// arrives twice is only kept once (instagram-bot.ts).
export async function receiveWebhook(
  db: Db,
  request: Request,
  deps: { instagram: Instagram; bot: BotDeps; later: (work: () => Promise<void>) => void },
): Promise<Response> {
  const raw = await request.text();
  if (!deps.instagram.checkSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return text("The signature is wrong.", 401);
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return text("That isn't JSON.", 400);
  }
  const kept = await takeInEvents(db, readWebhook(body));
  if (kept.length > 0) {
    deps.later(async () => {
      for (const message of kept) {
        try {
          await answerMessage(db, deps.bot, message.id, message.share);
        } catch (error) {
          console.error(`Answering Instagram message ${message.id} failed:`, error);
        }
      }
    });
  }
  return text("EVENT_RECEIVED", 200);
}

// Meta's deauthorize callback: the creator removed Creator Links in
// Instagram's settings.
export async function receiveDeauthorize(db: Db, request: Request, instagram: Instagram): Promise<Response> {
  const signed = await signedRequest(request, instagram);
  if (!signed) return text("The signed request is wrong.", 400);
  await instagramRemoved(db, signed.userId);
  return text("Removed.", 200);
}

// Meta's data-deletion callback. Meta wants the address of a page that says
// how the deletion stands, and a code for it.
export async function receiveDataDeletion(db: Db, request: Request, instagram: Instagram, baseUrl: string): Promise<Response> {
  const signed = await signedRequest(request, instagram);
  if (!signed) return text("The signed request is wrong.", 400);
  const code = await deleteInstagramData(db, signed.userId);
  return Response.json({ url: `${baseUrl.replace(/\/+$/, "")}/privacy?deletion=${code}`, confirmation_code: code });
}

async function signedRequest(request: Request, instagram: Instagram) {
  const form = await request.formData().catch(() => null);
  const value = form?.get("signed_request");
  return typeof value === "string" ? instagram.readSignedRequest(value) : null;
}

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}
