import { createHmac, timingSafeEqual } from "node:crypto";
import type { Picture } from "@/lib/assistant/assistant";
import { InstagramError, type InstagramPost } from "./instagram";

// What both of Meta's setups share (api.ts for Instagram Login,
// api-unified.ts for Unified Login): calling the Graph API, its errors,
// reading a post, and checking what Meta signs.

export const graphVersion = "v27.0";

export const postFields = "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp";

const pictureMaxBytes = 5 * 1024 * 1024;
const pictureTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

export function graphAddress(base: string, path: string, query: Record<string, string> = {}): URL {
  const url = new URL(`${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  return url;
}

// One call to the Graph API: its JSON body, or an InstagramError with a
// message the creator can read.
export function graphCaller(request: typeof fetch) {
  return async function call(url: URL, init: RequestInit = {}): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await request(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new InstagramError("Instagram couldn't be reached. Try again in a moment.");
    }
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !body || "error" in body || "error_type" in body) throw instagramError(body, response.status);
    return body;
  };
}

// An IG Media object as Creator Links keeps it.
export function readPost(raw: Record<string, unknown>, kind: "post" | "story" = "post"): InstagramPost {
  const text = (name: string) => (typeof raw[name] === "string" && raw[name] !== "" ? (raw[name] as string) : null);
  const timestamp = text("timestamp");
  return {
    id: String(raw.id),
    kind: text("media_product_type") === "STORY" ? "story" : kind,
    caption: text("caption"),
    permalink: text("permalink"),
    pictureUrl: text("thumbnail_url") ?? (text("media_type") === "VIDEO" ? null : text("media_url")),
    postedAt: timestamp ? parseTime(timestamp) : null,
  };
}

// The webhook's X-Hub-Signature-256 against the raw body, with any of the secrets.
export function checkSignature(secrets: (string | null)[], rawBody: string, signature: string | null): boolean {
  const given = /^sha256=([0-9a-f]{64})$/i.exec(signature ?? "")?.[1];
  if (!given) return false;
  return secrets
    .filter((secret): secret is string => Boolean(secret))
    .some((secret) => sameText(createHmac("sha256", secret).update(rawBody, "utf8").digest("hex"), given.toLowerCase()));
}

export function checkVerifyToken(expected: string, token: string | null): boolean {
  return token !== null && expected !== "" && sameText(token, expected);
}

// Meta's signed_request: <signature>.<payload>, both base64url, signed with
// the app secret. Null if no secret signed it.
export function readSignedRequest(secrets: (string | null)[], signedRequest: string): { userId: string } | null {
  const dot = signedRequest.indexOf(".");
  if (dot < 1) return null;
  const signature = Buffer.from(signedRequest.slice(0, dot), "base64url");
  const payload = signedRequest.slice(dot + 1);
  const valid = secrets
    .filter((secret): secret is string => Boolean(secret))
    .some((secret) => {
      const expected = createHmac("sha256", secret).update(payload).digest();
      return expected.length === signature.length && timingSafeEqual(expected, signature);
    });
  if (!valid) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (String(data.algorithm).toUpperCase() !== "HMAC-SHA256" || data.user_id === undefined) return null;
  return { userId: String(data.user_id) };
}

// A picture for the AI: only from https (or the pretend Instagram), only
// images, at most 5 MB, within 10 seconds.
export async function fetchPicture(send: typeof fetch, url: string): Promise<Picture | null> {
  if (!URL.canParse(url)) return null;
  const response = await send(url, { signal: AbortSignal.timeout(10_000), redirect: "follow" }).catch(() => null);
  if (!response?.ok) return null;
  const mediaType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  if (!pictureTypes.has(mediaType)) return null;
  const size = Number(response.headers.get("content-length") ?? 0);
  if (size > pictureMaxBytes) return null;
  const data = Buffer.from(await response.arrayBuffer());
  if (data.length > pictureMaxBytes) return null;
  return { mediaType: mediaType as Picture["mediaType"], base64: data.toString("base64") };
}

// Instagram's errors: { error: { message, code, error_subcode } }, or the
// code swap's { error_type, code, error_message }. The ones a creator can
// fix get a message that says how.
function instagramError(body: Record<string, unknown> | null, status: number): InstagramError {
  const error = (body?.error ?? body ?? {}) as Record<string, unknown>;
  const code = typeof error.code === "number" ? error.code : null;
  const subcode = typeof error.error_subcode === "number" ? error.error_subcode : null;
  const known: Record<string, string> = {
    "10/2534022": "Instagram only allows an answer within 24 hours of the follower's message.",
    "100/2534025": "Instagram doesn't allow a private reply to this comment.",
    "200/2534041": "Turn on \"Allow access to messages\" in Instagram's settings, under Messages and story replies.",
    "613/2534040": "Instagram's limit for messages was reached. Try again later.",
    "551/null": "This person isn't available on Instagram, or blocked the account.",
  };
  const message =
    known[`${code}/${subcode}`] ??
    (code === 190 ? "Instagram signed Creator Links out. Connect Instagram again." : null) ??
    (typeof error.message === "string" ? `Instagram said: ${error.message}` : null) ??
    (typeof error.error_message === "string" ? `Instagram said: ${error.error_message}` : null) ??
    `Instagram answered with error ${status}.`;
  return new InstagramError(message, code, subcode);
}

// Instagram writes times like 2019-09-26T22:36:43+0000.
function parseTime(text: string): Date | null {
  const time = Date.parse(text.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));
  return Number.isNaN(time) ? null : new Date(time);
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
