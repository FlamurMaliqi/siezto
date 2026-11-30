import { NextRequest } from "next/server";
import { beforeAll, expect, it } from "vitest";
import { proxy } from "./proxy";

function visit(method: string, path: string, password?: string) {
  const headers = password ? { authorization: `Basic ${btoa(`admin:${password}`)}` } : undefined;
  return proxy(new NextRequest(`http://localhost${path}`, { method, headers }));
}

// NextResponse.next() lets the request through to the page.
const passes = (response: Response) => response.headers.get("x-middleware-next") === "1";

beforeAll(() => {
  process.env.ADMIN_PASSWORD = "test-pass";
});

it("lets anyone follow a link, and booking systems post updates", () => {
  expect(passes(visit("GET", "/mia-alpina"))).toBe(true);
  expect(passes(visit("POST", "/webhooks/vayada"))).toBe(true);
  expect(passes(visit("POST", "/webhooks/lodgify/0f8fad5b-d9cb-469f-a165-70867728950e"))).toBe(true);
});

it("lets a hotel open its monthly check and mark bookings, but not call admin actions there", () => {
  expect(passes(visit("GET", "/check/abc_DEF-123"))).toBe(true);
  expect(passes(visit("POST", "/check/abc_DEF-123/mark"))).toBe(true);
  // Server actions post to the page they're on, so the page itself takes no posts.
  expect(visit("POST", "/check/abc_DEF-123").status).toBe(401);
  expect(
    proxy(
      new NextRequest("http://localhost/check/abc_DEF-123/mark", { method: "POST", headers: { "next-action": "x" } }),
    ).status,
  ).toBe(401);
  expect(visit("GET", "/check/abc/def").status).toBe(401);
});

it("asks for the password everywhere else", () => {
  expect(visit("GET", "/admin/hotels").status).toBe(401);
  expect(visit("GET", "/admin/connect/vayada").status).toBe(401);
  expect(visit("GET", "/webhooks/vayada").status).toBe(401);
  expect(visit("POST", "/webhooks/lodgify/a/b").status).toBe(401);
  expect(visit("POST", "/mia-alpina").status).toBe(401);
  expect(passes(visit("GET", "/admin/hotels", "test-pass"))).toBe(true);
});

it("lets hotels open their own pages and post their forms, but not call admin actions there", () => {
  expect(passes(visit("GET", "/hotel"))).toBe(true);
  expect(passes(visit("GET", "/hotel/sign-in/link/abc_DEF-123"))).toBe(true);
  expect(passes(visit("POST", "/hotel/sign-in/send"))).toBe(true);
  expect(passes(visit("POST", "/hotel/website/save"))).toBe(true);
  expect(
    proxy(new NextRequest("http://localhost/hotel/website/save", { method: "POST", headers: { "next-action": "x" } }))
      .status,
  ).toBe(401);
  expect(visit("GET", "/hotels").status).not.toBe(401);
  expect(visit("POST", "/hotels").status).toBe(401);
  // The hotel's sign-in cookie doesn't open the admin.
  expect(
    proxy(new NextRequest("http://localhost/admin/hotels", { headers: { cookie: "hotel_session=anything" } })).status,
  ).toBe(401);
});

it("lets creators open their own pages and post their forms, but not call admin actions there", () => {
  expect(passes(visit("GET", "/creator"))).toBe(true);
  expect(passes(visit("GET", "/creator/sign-in/link/abc_DEF-123"))).toBe(true);
  expect(passes(visit("POST", "/creator/sign-in/send"))).toBe(true);
  expect(
    proxy(new NextRequest("http://localhost/creator/sign-in/send", { method: "POST", headers: { "next-action": "x" } }))
      .status,
  ).toBe(401);
  expect(
    proxy(new NextRequest("http://localhost/admin/creators", { headers: { cookie: "creator_session=anything" } })).status,
  ).toBe(401);
});

it("lets Meta check Instagram's webhook address and post to it, and anyone read the privacy page", () => {
  expect(passes(visit("GET", "/webhooks/instagram"))).toBe(true);
  expect(passes(visit("POST", "/webhooks/instagram"))).toBe(true);
  expect(passes(visit("POST", "/webhooks/instagram/data-deletion"))).toBe(true);
  expect(visit("GET", "/webhooks/instagram/data-deletion").status).toBe(401);
  expect(passes(visit("GET", "/privacy"))).toBe(true);
});
