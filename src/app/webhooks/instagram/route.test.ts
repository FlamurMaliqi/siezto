import { NextRequest } from "next/server";
import { beforeAll, expect, it } from "vitest";
import { GET, POST } from "./route";

// Meta checks the webhook address with a GET before it sends anything.

beforeAll(() => {
  process.env.PGLITE_DIR = "memory://";
  process.env.PUBLIC_BASE_URL = "https://creator-links.test";
  process.env.INSTAGRAM_LOGIN = "instagram";
  process.env.INSTAGRAM_APP_ID = "app";
  process.env.INSTAGRAM_APP_SECRET = "secret";
  process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = "verify-me";
});

const check = (token: string) =>
  GET(new NextRequest(`http://localhost/webhooks/instagram?hub.mode=subscribe&hub.challenge=1158201444&hub.verify_token=${token}`));

it("answers Meta's check with the challenge, only for the right verify token", async () => {
  const right = await check("verify-me");
  expect(right.status).toBe(200);
  expect(await right.text()).toBe("1158201444");
  expect((await check("guess")).status).toBe(403);
});

it("refuses an unsigned post", async () => {
  const response = await POST(new Request("http://localhost/webhooks/instagram", { method: "POST", body: '{"object":"instagram"}' }));
  expect(response.status).toBe(401);
});
