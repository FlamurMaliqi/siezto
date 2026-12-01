import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pretendPicture } from "@/dev/pretend-picture";
import { createInstagramApi, graphVersion, type InstagramSettings, scopes } from "./api";
import { InstagramError } from "./instagram";

const settings: InstagramSettings = {
  appId: "123",
  appSecret: "instagram-secret",
  metaAppSecret: "meta-secret",
  webhookVerifyToken: "verify-me",
  loginUrl: "https://www.instagram.com",
  apiUrl: "https://api.instagram.com",
  graphUrl: "https://graph.instagram.com",
};

// A pretend Graph API that answers each call from a table.
function api(answers: Record<string, unknown>, now = () => Date.parse("2026-11-30T12:00:00Z")) {
  const calls: { url: URL; init?: RequestInit }[] = [];
  const instagram = createInstagramApi({
    ...settings,
    now,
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

describe("signing in", () => {
  it("sends the creator to Instagram's sign-in with the three scopes", () => {
    const url = new URL(api({}).instagram.authorizeUrl({ state: "s1", redirectUri: "https://cl.test/creator/instagram/connected" }));
    expect(`${url.origin}${url.pathname}`).toBe("https://www.instagram.com/oauth/authorize");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "123",
      redirect_uri: "https://cl.test/creator/instagram/connected",
      response_type: "code",
      scope: scopes.join(","),
      state: "s1",
    });
  });

  it("swaps the code for a 60-day token, reads the account and subscribes it", async () => {
    const { instagram, calls } = api({
      "POST api.instagram.com/oauth/access_token": { data: [{ access_token: "short", user_id: "app-1", permissions: scopes.join(",") }] },
      "GET graph.instagram.com/access_token": { access_token: "long", token_type: "bearer", expires_in: 5184000 },
      [`GET graph.instagram.com/${graphVersion}/me`]: { id: "app-1", user_id: "1784", username: "sara.travels" },
      [`POST graph.instagram.com/${graphVersion}/me/subscribed_apps`]: { success: true },
    });
    const login = await instagram.connect({ code: "abc#_", redirectUri: "https://cl.test/back" });
    expect(login).toEqual({
      token: "long",
      expiresAt: new Date(Date.parse("2026-11-30T12:00:00Z") + 5184000 * 1000),
      appUserId: "app-1",
      instagramId: "1784",
      username: "sara.travels",
    });
    const form = new URLSearchParams(String(calls[0].init?.body));
    expect(form.get("code")).toBe("abc");
    expect(form.get("client_secret")).toBe("instagram-secret");
    expect(calls[1].url.searchParams.get("grant_type")).toBe("ig_exchange_token");
    expect(calls[3].url.searchParams.get("subscribed_fields")).toBe("messages,comments");
  });

  it("refuses a sign-in that didn't allow messages and comments", async () => {
    const { instagram } = api({
      "POST api.instagram.com/oauth/access_token": { access_token: "short", user_id: "app-1", permissions: "instagram_business_basic" },
    });
    await expect(instagram.connect({ code: "abc", redirectUri: "x" })).rejects.toThrow("Please allow everything");
  });
});

describe("Instagram's errors", () => {
  it("says what a creator can do about the ones they can fix", async () => {
    const { instagram } = api({
      [`POST graph.instagram.com/${graphVersion}/me/messages`]: Response.json(
        { error: { message: "x", type: "OAuthException", code: 200, error_subcode: 2534041 } },
        { status: 403 },
      ),
    });
    const sending = instagram.send({ token: "t", instagramId: "1784" }, { userId: "6100" }, "hi");
    await expect(sending).rejects.toBeInstanceOf(InstagramError);
    await expect(sending).rejects.toThrow('Turn on "Allow access to messages"');
  });

  it("won't send more than Instagram's 1000 bytes", async () => {
    await expect(api({}).instagram.send({ token: "t", instagramId: "1784" }, { userId: "6100" }, "é".repeat(501))).rejects.toThrow(
      "longer than Instagram takes",
    );
  });
});

describe("checks", () => {
  const { instagram } = api({});

  it("checks a webhook's signature with either app secret", () => {
    const body = '{"object":"instagram","entry":[]}';
    const sign = (secret: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    expect(instagram.checkSignature(body, sign("instagram-secret"))).toBe(true);
    expect(instagram.checkSignature(body, sign("meta-secret"))).toBe(true);
    expect(instagram.checkSignature(body, sign("guess"))).toBe(false);
    expect(instagram.checkSignature(`${body} `, sign("instagram-secret"))).toBe(false);
    expect(instagram.checkSignature(body, null)).toBe(false);
  });

  it("checks Meta's verify token", () => {
    expect(instagram.checkVerifyToken("verify-me")).toBe(true);
    expect(instagram.checkVerifyToken("verify")).toBe(false);
    expect(instagram.checkVerifyToken(null)).toBe(false);
  });

  it("reads a signed_request only with the right signature", () => {
    const payload = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", issued_at: 1764504000, user_id: "app-1" })).toString("base64url");
    const signature = (secret: string) => createHmac("sha256", secret).update(payload).digest("base64url");
    expect(instagram.readSignedRequest(`${signature("instagram-secret")}.${payload}`)).toEqual({ userId: "app-1" });
    expect(instagram.readSignedRequest(`${signature("other")}.${payload}`)).toBeNull();
    expect(instagram.readSignedRequest(payload)).toBeNull();
  });

  it("fetches a picture for the AI, but only an image", async () => {
    const png = pretendPicture("A rooftop pool");
    const { instagram } = api({
      "GET cdn.test/story.png": new Response(new Uint8Array(png), { headers: { "content-type": "image/png" } }),
      "GET cdn.test/page": new Response("<html>", { headers: { "content-type": "text/html" } }),
    });
    expect(await instagram.fetchPicture("https://cdn.test/story.png")).toEqual({ mediaType: "image/png", base64: png.toString("base64") });
    expect(await instagram.fetchPicture("https://cdn.test/page")).toBeNull();
    expect(await instagram.fetchPicture("not a url")).toBeNull();
  });
});
