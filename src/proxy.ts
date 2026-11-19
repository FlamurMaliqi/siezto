import { type NextRequest, NextResponse } from "next/server";

// Creators' links (/<slug>) and the home page are public, and so are the
// addresses booking systems post booking updates to (/webhooks/<system>, and
// /webhooks/<system>/<hotel id> for pasted keys), which check each message's
// signature instead. Everything else, including
// every form post, needs the admin password. Without ADMIN_PASSWORD the
// admin is open under `npm run dev` and closed everywhere else.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isLinkOrHome =
    (request.method === "GET" || request.method === "HEAD") &&
    /^\/[a-z0-9-]*$/i.test(pathname) &&
    pathname.toLowerCase() !== "/admin";
  const isWebhook = request.method === "POST" && /^\/webhooks\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(pathname);
  if (isLinkOrHome || isWebhook) return NextResponse.next();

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
