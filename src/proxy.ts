import { type NextRequest, NextResponse } from "next/server";

// Creators' links (/<slug>), the home page and /privacy are public, and so
// are the addresses booking systems and Instagram post updates to
// (/webhooks/<system>, and /webhooks/<system>/<hotel id> for pasted keys),
// which check each message's signature instead. A hotel's monthly check
// (/check/<secret>) is public too: the secret in its link lets the hotel in.
// Its marks post to a route of their own, never as a server action, so an
// admin action can't be called through it. The hotel's own pages (/hotel/...)
// check the hotel's sign-in themselves, and their forms post to routes of
// their own in the same way; so do the creators' own pages (/creator/...).
// Everything else, including every other form post, needs the admin
// password. Without ADMIN_PASSWORD the admin is open under `npm run dev` and
// closed everywhere else.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isRead = request.method === "GET" || request.method === "HEAD";
  const isLinkOrHome = isRead && /^\/[a-z0-9-]*$/i.test(pathname) && pathname.toLowerCase() !== "/admin";
  const isWebhook =
    (request.method === "POST" && /^\/webhooks\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(pathname)) ||
    // Meta checks Instagram's webhook address with a GET.
    (request.method === "GET" && pathname === "/webhooks/instagram");
  const isHotelCheck =
    (isRead && /^\/check\/[A-Za-z0-9_-]+$/.test(pathname)) ||
    (request.method === "POST" &&
      /^\/check\/[A-Za-z0-9_-]+\/mark$/.test(pathname) &&
      !request.headers.has("next-action"));
  const isOwnPage =
    /^\/(?:hotel|creator)(?:\/|$)/.test(pathname) &&
    (isRead || (request.method === "POST" && !request.headers.has("next-action")));
  if (isLinkOrHome || isWebhook || isHotelCheck || isOwnPage) return NextResponse.next();

  const password = process.env.ADMIN_PASSWORD;
  if (!password) {
    return process.env.NODE_ENV === "development"
      ? NextResponse.next()
      : new NextResponse("Set ADMIN_PASSWORD to open the admin.", { status: 503 });
  }
  if (hasPassword(request.headers.get("authorization"), password)) return NextResponse.next();
  return new NextResponse("Sign in to open the admin.", {
    status: 401,
    headers: { "www-authenticate": 'Basic realm="Creator Links admin", charset="UTF-8"' },
  });
}

// Basic auth with any user name. The comparison takes the same time however
// much of the password is right.
function hasPassword(header: string | null, password: string): boolean {
  if (!header?.startsWith("Basic ")) return false;
  let credentials: string;
  try {
    credentials = atob(header.slice("Basic ".length));
  } catch {
    return false;
  }
  const given = credentials.slice(credentials.indexOf(":") + 1);
  let difference = given.length ^ password.length;
  for (let i = 0; i < password.length; i++) {
    difference |= password.charCodeAt(i) ^ given.charCodeAt(i % Math.max(given.length, 1));
  }
  return difference === 0;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
