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

it("asks for the password everywhere else", () => {
  expect(visit("GET", "/admin/hotels").status).toBe(401);
  expect(visit("GET", "/admin/connect/vayada").status).toBe(401);
  expect(visit("GET", "/webhooks/vayada").status).toBe(401);
  expect(visit("POST", "/webhooks/lodgify/a/b").status).toBe(401);
  expect(visit("POST", "/mia-alpina").status).toBe(401);
  expect(passes(visit("GET", "/admin/hotels", "test-pass"))).toBe(true);
});
