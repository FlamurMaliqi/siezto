import { type NextRequest, NextResponse } from "next/server";

// For the pages people sign in to, the hotels' and the creators': their
// forms post to route handlers, never to server actions (see src/proxy.ts).

// A cookie that only the server reads, for the pages under `path`.
export function cookieOptions(path: string, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path,
    maxAge: maxAgeSeconds,
  };
}

// Plain form posts don't get the check Next.js makes for server actions, so
// a form posted from another website is refused here. Browsers say where a
// post comes from in Sec-Fetch-Site, which a website can't change. Older
// browsers only send Origin, and the pages' "no-referrer" makes even their
// own posts send "null" there; then the SameSite cookie still keeps other
// websites out of a signed-in hotel's or creator's pages.
export function fromThisSite(request: NextRequest): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null) return site === "same-origin";
  const origin = request.headers.get("origin");
  if (origin === null || origin === "null") return true;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  return URL.canParse(origin) && new URL(origin).host === host;
}

// Back to a page after a form post. With an error, the page shows it.
export function seeOther(path: string, error?: string): NextResponse {
  const location = error ? `${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(error)}` : path;
  return new NextResponse(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}

export function refused(): NextResponse {
  return new NextResponse("This form has to be sent from Creator Links' own pages.", { status: 403 });
}

export async function readForm(request: NextRequest): Promise<(name: string) => string> {
  const form = await request.formData().catch(() => null);
  return (name) => {
    const value = form?.get(name);
    return typeof value === "string" ? value : "";
  };
}
