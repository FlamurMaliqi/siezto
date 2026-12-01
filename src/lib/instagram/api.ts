import {
  checkSignature,
  checkVerifyToken,
  fetchPicture,
  graphAddress,
  graphCaller,
  graphVersion,
  postFields,
  readPost,
  readSignedRequest,
} from "./graph";
import { type Instagram, InstagramError } from "./instagram";

// The Instagram API with Instagram Login, as docs/research/instagram.md
// describes it. Meta's newer Unified Login is api-unified.ts, behind the
// same Instagram; what both share is in graph.ts.

export { graphVersion };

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

export function createInstagramApi(settings: InstagramSettings): Instagram {
  const request = settings.fetch ?? ((input, init) => fetch(input, init));
  const call = graphCaller(request);
  const graph = (path: string, query: Record<string, string> = {}) => graphAddress(settings.graphUrl, path, query);
  const secrets = [settings.appSecret, settings.metaAppSecret];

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

    // Instagram Login's token stands for the account, so these say /me.
    async recentPosts({ token }) {
      const body = await call(graph(`${graphVersion}/me/media`, { fields: postFields, limit: "25", access_token: token }));
      return Array.isArray(body.data) ? body.data.map((raw) => readPost(raw as Record<string, unknown>)) : [];
    },

    async post({ token }, id) {
      if (!/^\d+$/.test(id)) return null;
      try {
        return readPost(await call(graph(`${graphVersion}/${id}`, { fields: postFields, access_token: token })));
      } catch (error) {
        // Another account's post, or one that's gone.
        if (error instanceof InstagramError && error.code === 100) return null;
        throw error;
      }
    },

    async followerName({ token }, followerId) {
      if (!/^\d+$/.test(followerId)) return null;
      const body = await call(graph(`${graphVersion}/${followerId}`, { fields: "username", access_token: token }));
      return typeof body.username === "string" ? body.username : null;
    },

    async send({ token }, to, text) {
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
      return checkSignature(secrets, rawBody, signature);
    },

    checkVerifyToken(token) {
      return checkVerifyToken(settings.webhookVerifyToken, token);
    },

    readSignedRequest(signedRequest) {
      return readSignedRequest(secrets, signedRequest);
    },
  };
}
