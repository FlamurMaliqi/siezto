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

// The Instagram API with Unified Login, the setup Meta gives new apps, as
// docs/research/instagram.md ("Unified Login, for a new app") describes it.
// The creator logs in with Instagram or Facebook in Meta's dialog, picks a
// business portfolio and the Instagram account to share, and Creator Links
// gets a token for that portfolio. Every call goes to graph.facebook.com
// with the account's id in the path: with this token, /me is Meta's
// "business integration system user", not the Instagram account.

// What the assistant needs. The login configuration in the App Dashboard
// asks for them; Meta always includes the first two.
export const unifiedScopes = ["instagram_basic", "instagram_manage_messages", "instagram_manage_comments"];

export type UnifiedLoginSettings = {
  // The Meta app's id and secret (App settings > Basic), not the Instagram ones.
  appId: string;
  appSecret: string;
  // The id of the login configuration made under "API setup with Unified login".
  configId: string;
  // The token typed into the App Dashboard with the webhook address.
  webhookVerifyToken: string;
  // Facebook's login dialog and Graph API. Only the pretend Instagram changes these.
  loginUrl: string;
  graphUrl: string;
  fetch?: typeof fetch;
  now?: () => number;
};

export function createUnifiedLoginApi(settings: UnifiedLoginSettings): Instagram {
  const request = settings.fetch ?? ((input, init) => fetch(input, init));
  const call = graphCaller(request);
  const graph = (path: string, query: Record<string, string> = {}) => graphAddress(settings.graphUrl, path, query);
  const secrets = [settings.appSecret];

  // When the token runs out: debug_token's expires_at (0 is never), or the
  // code swap's expires_in. Meta's default is a token that never runs out.
  function expiry(expiresAt: unknown, expiresIn: unknown): Date | null {
    const at = Number(expiresAt);
    if (expiresAt !== undefined && Number.isFinite(at)) return at > 0 ? new Date(at * 1000) : null;
    const seconds = Number(expiresIn);
    return expiresIn !== undefined && Number.isFinite(seconds) && seconds > 0
      ? new Date((settings.now?.() ?? Date.now()) + seconds * 1000)
      : null;
  }

  return {
    authorizeUrl({ state, redirectUri }) {
      const url = new URL(`${settings.loginUrl.replace(/\/+$/, "")}/dialog/oauth`);
      url.searchParams.set("client_id", settings.appId);
      url.searchParams.set("config_id", settings.configId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("response_type", "code");
      // Always shows both the Instagram and the Facebook option.
      url.searchParams.set("prompt", "login");
      url.searchParams.set("state", state);
      return url.toString();
    },

    async connect({ code, redirectUri }) {
      const swapped = await call(
        graph(`${graphVersion}/oauth/access_token`, {
          client_id: settings.appId,
          client_secret: settings.appSecret,
          redirect_uri: redirectUri,
          code: code.replace(/#_(=_)?$/, ""),
        }),
      );
      const token = swapped.access_token;
      if (typeof token !== "string") throw new InstagramError("Instagram's answer had no token.");

      // What the token allows and when it runs out. If Meta won't say, the
      // calls below still find out whether it works.
      const checked = await call(graph("debug_token", { input_token: token, access_token: `${settings.appId}|${settings.appSecret}` }))
        .then((body) => record(body.data))
        .catch(() => null);
      if (checked?.is_valid === false) throw new InstagramError("Meta's sign-in didn't work. Please try again.");
      const granted = Array.isArray(checked?.scopes) ? checked.scopes.map(String) : null;
      if (granted && unifiedScopes.some((scope) => !granted.includes(scope))) {
        throw new InstagramError("Please allow everything Creator Links asks for: it needs your messages and comments to answer.");
      }

      const me = await call(graph(`${graphVersion}/me`, { fields: "id,client_business_id", access_token: token }));
      const assigned = await call(graph(`${graphVersion}/me/assigned_instagram_accounts`, { fields: "id,username", access_token: token }));
      const accounts = (Array.isArray(assigned.data) ? assigned.data.map(record) : []).filter((account) => account?.id !== undefined);
      if (accounts.length === 0) {
        throw new InstagramError("Meta didn't share an Instagram account with Creator Links. Connect again and pick your Instagram account.");
      }
      if (accounts.length > 1) {
        throw new InstagramError(
          `You shared ${accounts.length} Instagram accounts. Connect again and pick only the one your assistant should answer for.`,
        );
      }
      const [account] = accounts;
      if (!account || typeof account.username !== "string") throw new InstagramError("Instagram didn't say which account this is.");
      const instagramId = String(account.id);
      await call(graph(`${graphVersion}/${instagramId}/subscribed_apps`, { subscribed_fields: "messages,comments", access_token: token }), {
        method: "POST",
      });
      return {
        token,
        expiresAt: expiry(checked?.expires_at, swapped.expires_in),
        // The system user's id; Meta's callbacks may name it.
        appUserId: String(me.id ?? instagramId),
        instagramId,
        username: account.username,
      };
    },

    // No refresh: renewing a system-user token needs the business_management
    // permission, which Creator Links doesn't ask for. The configuration
    // should give tokens that never run out.

    async recentPosts({ token, instagramId }) {
      const body = await call(graph(`${graphVersion}/${instagramId}/media`, { fields: postFields, limit: "25", access_token: token }));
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

    // Not documented for Unified Login; the bot carries on without a name.
    async followerName({ token }, followerId) {
      if (!/^\d+$/.test(followerId)) return null;
      const body = await call(graph(`${graphVersion}/${followerId}`, { fields: "username", access_token: token }));
      return typeof body.username === "string" ? body.username : null;
    },

    async send({ token, instagramId }, to, text) {
      if (Buffer.byteLength(text, "utf8") > 1000) throw new InstagramError("The message is longer than Instagram takes.");
      const recipient = "commentId" in to ? { comment_id: to.commentId } : { id: to.userId };
      const body = await call(graph(`${graphVersion}/${instagramId}/messages`), {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ recipient, message: { text } }),
      });
      if (typeof body.message_id !== "string") throw new InstagramError("Instagram didn't say it sent the message.");
      return body.message_id;
    },

    async unsubscribe({ token, instagramId }) {
      await call(graph(`${graphVersion}/${instagramId}/subscribed_apps`, { access_token: token }), { method: "DELETE" });
    },

    async fetchPicture(url) {
      return fetchPicture(request, url);
    },

    // Unified Login has one secret, the Meta app's: it signs webhooks and
    // Meta's callbacks.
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

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
