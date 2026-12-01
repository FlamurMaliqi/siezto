import { afterEach, expect, it } from "vitest";
import { instagramFromEnv } from "./index";

// instagramFromEnv() picks Meta's setup by INSTAGRAM_LOGIN.

const names = [
  "INSTAGRAM_LOGIN",
  "META_APP_ID",
  "META_APP_SECRET",
  "META_LOGIN_CONFIG_ID",
  "FACEBOOK_LOGIN_URL",
  "INSTAGRAM_APP_ID",
  "INSTAGRAM_APP_SECRET",
  "INSTAGRAM_LOGIN_URL",
];
const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));

afterEach(() => {
  for (const name of names) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

function set(values: Record<string, string>) {
  for (const name of names) delete process.env[name];
  Object.assign(process.env, values);
}

const signInPage = () => {
  const url = new URL(instagramFromEnv()?.authorizeUrl({ state: "s", redirectUri: "https://cl.test/back" }) ?? "about:blank");
  return `${url.origin}${url.pathname}`;
};

const unified = { META_APP_ID: "987", META_APP_SECRET: "meta-secret", META_LOGIN_CONFIG_ID: "555" };
const instagramLogin = { INSTAGRAM_APP_ID: "123", INSTAGRAM_APP_SECRET: "instagram-secret" };

it("uses Unified Login with INSTAGRAM_LOGIN=unified, and Instagram Login with instagram", () => {
  set({ INSTAGRAM_LOGIN: "unified", ...unified, ...instagramLogin });
  expect(signInPage()).toBe("https://www.facebook.com/dialog/oauth");
  set({ INSTAGRAM_LOGIN: " Instagram ", ...unified, ...instagramLogin });
  expect(signInPage()).toBe("https://www.instagram.com/oauth/authorize");
});

it("isn't set up without INSTAGRAM_LOGIN, with another value, or with a value missing", () => {
  set({ ...unified, ...instagramLogin });
  expect(instagramFromEnv()).toBeNull();
  set({ INSTAGRAM_LOGIN: "facebook", ...unified, ...instagramLogin });
  expect(instagramFromEnv()).toBeNull();
  set({ INSTAGRAM_LOGIN: "unified", ...unified, META_LOGIN_CONFIG_ID: "", ...instagramLogin });
  expect(instagramFromEnv()).toBeNull();
  set({ INSTAGRAM_LOGIN: "instagram", ...unified, INSTAGRAM_APP_ID: "123" });
  expect(instagramFromEnv()).toBeNull();
});

it("points at the pretend Facebook when told to", () => {
  set({ INSTAGRAM_LOGIN: "unified", ...unified, FACEBOOK_LOGIN_URL: "http://localhost:4300" });
  expect(signInPage()).toBe("http://localhost:4300/dialog/oauth");
});
