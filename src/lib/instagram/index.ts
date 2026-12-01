import { createInstagramApi } from "./api";
import { createUnifiedLoginApi } from "./api-unified";
import type { Instagram } from "./instagram";

export * from "./events";
export * from "./instagram";
export { readWebhook } from "./webhooks";

// Instagram as this server's settings say, or null without them: then
// creators can't connect it. INSTAGRAM_LOGIN says which of Meta's setups the
// Meta app uses: "unified" (Unified Login, what new apps get) or
// "instagram" (Instagram Login); see .env.example. `npm run dev` points at
// the pretend Instagram (.env.development).
export function instagramFromEnv(): Instagram | null {
  const env = process.env;
  const webhookVerifyToken = env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN ?? "";
  const kind = env.INSTAGRAM_LOGIN?.trim().toLowerCase();
  if (kind === "unified") {
    if (!env.META_APP_ID || !env.META_APP_SECRET || !env.META_LOGIN_CONFIG_ID) return null;
    return createUnifiedLoginApi({
      appId: env.META_APP_ID,
      appSecret: env.META_APP_SECRET,
      configId: env.META_LOGIN_CONFIG_ID,
      webhookVerifyToken,
      loginUrl: env.FACEBOOK_LOGIN_URL || "https://www.facebook.com",
      graphUrl: env.FACEBOOK_GRAPH_URL || "https://graph.facebook.com",
    });
  }
  if (kind === "instagram") {
    if (!env.INSTAGRAM_APP_ID || !env.INSTAGRAM_APP_SECRET) return null;
    return createInstagramApi({
      appId: env.INSTAGRAM_APP_ID,
      appSecret: env.INSTAGRAM_APP_SECRET,
      metaAppSecret: env.META_APP_SECRET || null,
      webhookVerifyToken,
      loginUrl: env.INSTAGRAM_LOGIN_URL || "https://www.instagram.com",
      apiUrl: env.INSTAGRAM_API_URL || "https://api.instagram.com",
      graphUrl: env.INSTAGRAM_GRAPH_URL || "https://graph.instagram.com",
    });
  }
  return null;
}
