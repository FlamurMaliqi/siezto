import { createHmac, timingSafeEqual } from "node:crypto";
import type { Picture } from "@/lib/assistant/assistant";
import { type Instagram, InstagramError, type InstagramPost } from "./instagram";

// The Instagram API with Instagram Login, as docs/research/instagram.md
// describes it. Everything Meta-specific is in this file, so another setup
// (Meta's newer "Unified Login") can replace it behind the same Instagram.

export const graphVersion = "v27.0";

// What the assistant needs: reading the account, and its messages and comments.
export const scopes = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
];

export type InstagramSettings = {
  // The Instagram app's id and secret, from the App Dashboard's
  // "Business login settings".
  appId: string;
  appSecret: string;
  // Meta's app secret (App settings > Basic), if it signs webhooks instead.
  // The docs don't say which one does, so either is taken.
  metaAppSecret: string | null;
  // The token typed into the App Dashboard with the webhook address.
  webhookVerifyToken: string;
  // Where the sign-in page, the token swap and the API are. Only the
  // pretend Instagram changes these.
  loginUrl: string;
  apiUrl: string;
  graphUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
};

const pictureMaxBytes = 5 * 1024 * 1024;
const pictureTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

export function createInstagramApi(settings: InstagramSettings): Instagram {
  const request = settings.fetch ?? ((input, init) => fetch(input, init));
  const graph = (path: string, query: Record<string, string> = {}) => {
    const url = new URL(`${settings.graphUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`);
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    return url;
  };

  async function call(url: URL, init: RequestInit = {}): Promise<Record<string, unknown>> {
    let response: Response;
    try {
      response = await request(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new InstagramError("Instagram couldn't be reached. Try again in a moment.");
    }
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok || !body || "error" in body || "error_type" in body) throw instagramError(body, response.status);
    return body;
  }

  // The code swap's answer comes wrapped in data: [...] in the docs; flat
  // works too.
  const unwrap = (body: Record<string, unknown>) =>
    Array.isArray(body.data) && body.data.length > 0 ? (body.data[0] as Record<string, unknown>) : body;

  function longLived(body: Record<string, unknown>) {
    const token = body.access_token;
    const seconds = Number(body.expires_in);
    if (typeof token !== "string" || !Number.isFinite(seconds)) throw new InstagramError("Instagram's answer had no token.");
    return { token, expiresAt: new Date((settings.now?.() ?? Date.now()) + seconds * 1000) };
  }

  function post(raw: Record<string, unknown>, kind: "post" | "story" = "post"): InstagramPost {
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

  const postFields = "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp";

  return {
    authorizeUrl({ state, redirectUri }) {
      const url = new URL(`${settings.loginUrl.replace(/\/+$/, "")}/oauth/authorize`);
      url.searchParams.set("client_id", settings.appId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", scopes.join(","));
      url.searchParams.set("state", state);
      return url.toString();
    },

    async connect({ code, redirectUri }) {
      const swapped = unwrap(
        await call(new URL(`${settings.apiUrl.replace(/\/+$/, "")}/oauth/access_token`), {
          method: "POST",
          body: new URLSearchParams({
            client_id: settings.appId,
            client_secret: settings.appSecret,
            grant_type: "authorization_code",
            redirect_uri: redirectUri,
            // Instagram adds #_ to the code on the way back; it isn't part of it.
            code: code.replace(/#_$/, ""),
          }),
        }),
      );
      const shortToken = swapped.access_token;
      if (typeof shortToken !== "string") throw new InstagramError("Instagram's answer had no token.");
      const granted = typeof swapped.permissions === "string" ? swapped.permissions.split(",") : scopes;
      const missing = scopes.filter((scope) => !granted.map((p) => p.trim()).includes(scope));
      if (missing.length > 0) {
        throw new InstagramError("Please allow everything Creator Links asks for: it needs your messages and comments to answer.");
      }
      const { token, expiresAt } = longLived(
        await call(graph("access_token", { grant_type: "ig_exchange_token", client_secret: settings.appSecret, access_token: shortToken })),
      );
      const me = unwrap(await call(graph(`${graphVersion}/me`, { fields: "id,user_id,username,account_type", access_token: token })));
      if (me.user_id === undefined || typeof me.username !== "string") throw new InstagramError("Instagram didn't say which account this is.");
      await call(graph(`${graphVersion}/me/subscribed_apps`, { subscribed_fields: "messages,comments", access_token: token }), {
        method: "POST",
      });
      return {
        token,
        expiresAt,
        appUserId: String(me.id ?? swapped.user_id),
        instagramId: String(me.user_id),
        username: me.username,
      };
    },

    async refresh(token) {
      return longLived(await call(graph("refresh_access_token", { grant_type: "ig_refresh_token", access_token: token })));
    },

    async recentPosts(token) {
      const body = await call(graph(`${graphVersion}/me/media`, { fields: postFields, limit: "25", access_token: token }));
      return Array.isArray(body.data) ? body.data.map((raw) => post(raw as Record<string, unknown>)) : [];
    },

    async post(token, id) {
      if (!/^\d+$/.test(id)) return null;
      try {
        return post(await call(graph(`${graphVersion}/${id}`, { fields: postFields, access_token: token })));
      } catch (error) {
        // Another account's post, or one that's gone.
        if (error instanceof InstagramError && error.code === 100) return null;
        throw error;
      }
    },

    async followerName(token, followerId) {
      if (!/^\d+$/.test(followerId)) return null;
      const body = await call(graph(`${graphVersion}/${followerId}`, { fields: "username", access_token: token }));
      return typeof body.username === "string" ? body.username : null;
    },

    async send(token, to, text) {
      if (Buffer.byteLength(text, "utf8") > 1000) throw new InstagramError("The message is longer than Instagram takes.");
      const recipient = "commentId" in to ? { comment_id: to.commentId } : { id: to.userId };
      const body = await call(graph(`${graphVersion}/me/messages`), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ recipient, message: { text } }),
      });
      if (typeof body.message_id !== "string") throw new InstagramError("Instagram didn't say it sent the message.");
      return body.message_id;
    },

    async fetchPicture(url) {
      return fetchPicture(request, url);
    },

    checkSignature(rawBody, signature) {
      const given = /^sha256=([0-9a-f]{64})$/i.exec(signature ?? "")?.[1];
      if (!given) return false;
      return [settings.appSecret, settings.metaAppSecret]
        .filter((secret): secret is string => Boolean(secret))
        .some((secret) => sameText(createHmac("sha256", secret).update(rawBody, "utf8").digest("hex"), given.toLowerCase()));
    },

    checkVerifyToken(token) {
      return token !== null && settings.webhookVerifyToken !== "" && sameText(token, settings.webhookVerifyToken);
    },

    readSignedRequest(signedRequest) {
      const dot = signedRequest.indexOf(".");
      if (dot < 1) return null;
      const signature = Buffer.from(signedRequest.slice(0, dot), "base64url");
      const payload = signedRequest.slice(dot + 1);
      const signedWith = [settings.appSecret, settings.metaAppSecret].filter((secret): secret is string => Boolean(secret));
      const valid = signedWith.some((secret) => {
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
    },
  };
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
