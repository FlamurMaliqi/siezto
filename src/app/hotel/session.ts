import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { cache } from "react";
import { getDb } from "@/db";
import { signedInHotel, signInRules } from "@/server/hotel-sign-in";
import { getHotel } from "@/server/hotels";
import { cookieOptions } from "../form-posts";

export { fromThisSite, readForm, refused, seeOther } from "../form-posts";

// The hotel's sign-in on its own pages. The device keeps a session token in
// a cookie that only the server reads; it's needed to sign in, not for
// tracking. The pages read it with cookies(); their forms post to route
// handlers, never to server actions (see src/proxy.ts), which read it from
// the request.

export const sessionCookie = "hotel_session";
// The email typed on the sign-in page, so the code page knows it.
export const signInEmailCookie = "hotel_sign_in";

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
