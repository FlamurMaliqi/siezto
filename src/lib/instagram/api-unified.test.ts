import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createUnifiedLoginApi, type UnifiedLoginSettings, unifiedScopes } from "./api-unified";
import { graphVersion } from "./graph";
import { InstagramError } from "./instagram";

const settings: UnifiedLoginSettings = {
  appId: "987",
  appSecret: "meta-secret",
  configId: "555",
  webhookVerifyToken: "verify-me",
  loginUrl: "https://www.facebook.com",
  graphUrl: "https://graph.facebook.com",
};
const now = Date.parse("2026-12-01T12:00:00Z");
const access = { token: "suat", instagramId: "1784" };

// A pretend Graph API that answers each call from a table.
function api(answers: Record<string, unknown>) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const instagram = createUnifiedLoginApi({
    ...settings,
    now: () => now,
    fetch: async (input, init) => {
      const url = new URL(String(input));
      calls.push({ url, init });
      const answer = answers[`${init?.method ?? "GET"} ${url.host}${url.pathname}`];
      if (answer === undefined) return Response.json({ error: { message: "Unknown", code: 100 } }, { status: 400 });
      return answer instanceof Response ? answer : Response.json(answer);
    },
  });
  return { instagram, calls };
}

// Meta's answers for a creator who shared one Instagram account.
const signIn = (rest: Record<string, unknown> = {}) => ({
  [`GET graph.facebook.com/${graphVersion}/oauth/access_token`]: { access_token: "suat", token_type: "bearer" },
  "GET graph.facebook.com/debug_token": { data: { app_id: "987", type: "SYSTEM_USER", is_valid: true, expires_at: 0, scopes: unifiedScopes, user_id: "su-1" } },
  [`GET graph.facebook.com/${graphVersion}/me`]: { client_business_id: "biz-1", id: "su-1" },
  [`GET graph.facebook.com/${graphVersion}/me/assigned_instagram_accounts`]: { data: [{ id: "1784", username: "sara.travels" }], paging: {} },
  [`POST graph.facebook.com/${graphVersion}/1784/subscribed_apps`]: { success: true },
  ...rest,
});

describe("signing in", () => {
  it("sends the creator to Meta's login dialog with the configuration, showing both Instagram and Facebook", () => {
    const url = new URL(api({}).instagram.authorizeUrl({ state: "s1", redirectUri: "https://cl.test/creator/instagram/connected" }));
    expect(`${url.origin}${url.pathname}`).toBe("https://www.facebook.com/dialog/oauth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "987",
      config_id: "555",
      redirect_uri: "https://cl.test/creator/instagram/connected",
      response_type: "code",
      prompt: "login",
      state: "s1",
    });
  });

  it("swaps the code with the Meta app's id and secret, finds the shared account and subscribes it", async () => {
    const { instagram, calls } = api(signIn());
    const login = await instagram.connect({ code: "abc#_=_", redirectUri: "https://cl.test/back" });
    expect(login).toEqual({ token: "suat", expiresAt: null, appUserId: "su-1", instagramId: "1784", username: "sara.travels" });
    const swap = calls[0].url.searchParams;
    expect(Object.fromEntries(swap)).toEqual({ client_id: "987", client_secret: "meta-secret", redirect_uri: "https://cl.test/back", code: "abc" });
    expect(calls[1].url.searchParams.get("access_token")).toBe("987|meta-secret");
    expect(calls[1].url.searchParams.get("input_token")).toBe("suat");
    const subscribe = calls.find((call) => call.url.pathname.endsWith("/subscribed_apps"));
    expect(subscribe?.url.pathname).toBe(`/${graphVersion}/1784/subscribed_apps`);
    expect(subscribe?.url.searchParams.get("subscribed_fields")).toBe("messages,comments");
  });

  it("keeps when a token runs out, from debug_token or else from the code swap", async () => {
    const expiring = api(signIn({ "GET graph.facebook.com/debug_token": { data: { is_valid: true, expires_at: 1770000000, scopes: unifiedScopes } } }));
    expect((await expiring.instagram.connect({ code: "c", redirectUri: "x" })).expiresAt).toEqual(new Date(1770000000 * 1000));

    // Meta wouldn't say: the code swap's expires_in counts, and without it the token is taken to last.
    const silent = { "GET graph.facebook.com/debug_token": Response.json({ error: { message: "x", code: 1 } }, { status: 400 }) };
    const swapSays = api(
      signIn({ ...silent, [`GET graph.facebook.com/${graphVersion}/oauth/access_token`]: { access_token: "suat", expires_in: 5184000 } }),
    );
    expect((await swapSays.instagram.connect({ code: "c", redirectUri: "x" })).expiresAt).toEqual(new Date(now + 5184000 * 1000));
    expect((await api(signIn(silent)).instagram.connect({ code: "c", redirectUri: "x" })).expiresAt).toBeNull();
  });

  it("refuses a sign-in without messages and comments", async () => {
    const { instagram } = api(
      signIn({ "GET graph.facebook.com/debug_token": { data: { is_valid: true, expires_at: 0, scopes: ["instagram_basic", "instagram_manage_messages"] } } }),
    );
    await expect(instagram.connect({ code: "c", redirectUri: "x" })).rejects.toThrow("Please allow everything");
  });

  it("asks for one Instagram account when the creator shared several, or none", async () => {
    const two = { data: [{ id: "1784", username: "sara.travels" }, { id: "1785", username: "sara.eats" }] };
    const several = api(signIn({ [`GET graph.facebook.com/${graphVersion}/me/assigned_instagram_accounts`]: two }));
    await expect(several.instagram.connect({ code: "c", redirectUri: "x" })).rejects.toThrow(
      "You shared 2 Instagram accounts. Connect again and pick only the one your assistant should answer for.",
    );
    // Nothing was subscribed.
    expect(several.calls.some((call) => call.url.pathname.endsWith("/subscribed_apps"))).toBe(false);
    const none = api(signIn({ [`GET graph.facebook.com/${graphVersion}/me/assigned_instagram_accounts`]: { data: [] } }));
    await expect(none.instagram.connect({ code: "c", redirectUri: "x" })).rejects.toThrow("didn't share an Instagram account");
  });

  it("can't renew a token: Unified Login's are meant to last", () => {
    expect(api({}).instagram.refresh).toBeUndefined();
  });
});

describe("calls for the account", () => {
  it("puts the account's id in the path, where Instagram Login says /me", async () => {
    const { instagram, calls } = api({
      [`GET graph.facebook.com/${graphVersion}/1784/media`]: {
        data: [{ id: "1800", caption: "Rooftop @hotelalma", media_type: "IMAGE", media_url: "https://cdn/1.jpg", timestamp: "2026-11-28T10:00:00+0000" }],
      },
      [`POST graph.facebook.com/${graphVersion}/1784/messages`]: { recipient_id: "6100", message_id: "m-1" },
      [`DELETE graph.facebook.com/${graphVersion}/1784/subscribed_apps`]: { success: true },
    });
    expect(await instagram.recentPosts(access)).toEqual([
      { id: "1800", kind: "post", caption: "Rooftop @hotelalma", permalink: null, pictureUrl: "https://cdn/1.jpg", postedAt: new Date("2026-11-28T10:00:00Z") },
    ]);
    expect(await instagram.send(access, { commentId: "c1" }, "hi")).toBe("m-1");
    const sent = calls.at(-1);
    expect(sent?.init?.headers).toMatchObject({ authorization: "Bearer suat" });
    expect(JSON.parse(String(sent?.init?.body))).toEqual({ recipient: { comment_id: "c1" }, message: { text: "hi" } });
    await instagram.unsubscribe?.(access);
    expect(`${calls.at(-1)?.init?.method} ${calls.at(-1)?.url.pathname}`).toBe(`DELETE /${graphVersion}/1784/subscribed_apps`);
  });

  it("answers null for a post that isn't the creator's", async () => {
    expect(await api({}).instagram.post(access, "1999")).toBeNull();
  });

  it("says what a creator can do about Meta's errors", async () => {
    const { instagram } = api({
      [`POST graph.facebook.com/${graphVersion}/1784/messages`]: Response.json(
        { error: { message: "x", type: "OAuthException", code: 190 } },
        { status: 400 },
      ),
    });
    const sending = instagram.send(access, { userId: "6100" }, "hi");
    await expect(sending).rejects.toBeInstanceOf(InstagramError);
    await expect(sending).rejects.toThrow("Connect Instagram again");
  });
});

describe("checks", () => {
  const { instagram } = api({});

  it("checks webhooks and Meta's callbacks with the Meta app's secret only", () => {
    const body = '[{"object":"instagram","entry":[]}]';
    const sign = (secret: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    expect(instagram.checkSignature(body, sign("meta-secret"))).toBe(true);
    expect(instagram.checkSignature(body, sign("instagram-secret"))).toBe(false);

    const payload = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", issued_at: 1764504000, user_id: "su-1" })).toString("base64url");
    const signature = (secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");
    expect(instagram.readSignedRequest(`${signature("meta-secret")}.${payload}`)).toEqual({ userId: "su-1" });
    expect(instagram.readSignedRequest(`${signature("other")}.${payload}`)).toBeNull();
    expect(instagram.checkVerifyToken("verify-me")).toBe(true);
  });
});
