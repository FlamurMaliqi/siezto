import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { type NextRequest, NextResponse } from "next/server";
import { cache } from "react";
import { getDb } from "@/db";
import { signedInHotel, signInRules } from "@/server/hotel-sign-in";
import { getHotel } from "@/server/hotels";

// The hotel's sign-in on its own pages. The device keeps a session token in
// a cookie that only the server reads; it's needed to sign in, not for
// tracking. The pages read it with cookies(); their forms post to route
// handlers, never to server actions (see src/proxy.ts), which read it from
// the request.

export const sessionCookie = "hotel_session";
// The email typed on the sign-in page, so the code page knows it.
export const signInEmailCookie = "hotel_sign_in";

function cookieOptions(path: string, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path,
    maxAge: maxAgeSeconds,
  };
}

export const sessionCookieOptions = () => cookieOptions("/hotel", signInRules.sessionDays * 24 * 60 * 60);
export const signInEmailCookieOptions = () => cookieOptions("/hotel/sign-in", signInRules.validMinutes * 60);

// The signed-in hotel, for a page. Null when the device isn't signed in.
// The cookie is read before the database is opened: during `next build` that
// makes the page dynamic before anything opens the embedded database, which
// several build workers can't open at the same time.
export const currentHotel = cache(async () => {
  const token = (await cookies()).get(sessionCookie)?.value;
  const db = await getDb();
  const session = await signedInHotel(db, token);
  const hotel = session && (await getHotel(db, session.hotelId));
  return session && hotel ? { db, hotel, email: session.email } : null;
});

// For the setup pages: the signed-in hotel, or off to the sign-in page.
export async function requireHotel() {
  const signedIn = await currentHotel();
  if (!signedIn) redirect("/hotel/sign-in");
  return signedIn;
}

// The signed-in hotel, for a route handler.
export async function hotelFromRequest(request: NextRequest) {
  const db = await getDb();
  const session = await signedInHotel(db, request.cookies.get(sessionCookie)?.value);
  const hotel = session && (await getHotel(db, session.hotelId));
  return session && hotel ? { db, hotel, email: session.email } : null;
}

// Plain form posts don't get the check Next.js makes for server actions, so
// a form posted from another website is refused here. Browsers say where a
// post comes from in Sec-Fetch-Site, which a website can't change. Older
// browsers only send Origin, and the hotel pages' "no-referrer" makes even
// their own posts send "null" there; then the SameSite cookie still keeps
// other websites out of a signed-in hotel's pages.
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
  const location = error ? `${path}?error=${encodeURIComponent(error)}` : path;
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
