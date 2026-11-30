import { createInstagramApi } from "./api";
import type { Instagram } from "./instagram";

export * from "./events";
export * from "./instagram";
export { readWebhook } from "./webhooks";

// Instagram as this server's settings say, or null without them: then
// creators can't connect it. `npm run dev` points at the pretend Instagram
// (.env.development).
export function instagramFromEnv(): Instagram | null {
  const appId = process.env.INSTAGRAM_APP_ID;
  const appSecret = process.env.INSTAGRAM_APP_SECRET;
  if (!appId || !appSecret) return null;
  return createInstagramApi({
    appId,
    appSecret,
    metaAppSecret: process.env.META_APP_SECRET || null,
    webhookVerifyToken: process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN ?? "",
    loginUrl: process.env.INSTAGRAM_LOGIN_URL || "https://www.instagram.com",
    apiUrl: process.env.INSTAGRAM_API_URL || "https://api.instagram.com",
    graphUrl: process.env.INSTAGRAM_GRAPH_URL || "https://graph.instagram.com",
  });
}
