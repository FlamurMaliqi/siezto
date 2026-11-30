import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { cache } from "react";
import { getDb } from "@/db";
import { signedInCreator } from "@/server/creator-sign-in";
import { getCreator } from "@/server/creators";
import { signInRules } from "@/server/sign-in";
import { cookieOptions } from "../form-posts";

export { fromThisSite, readForm, refused, seeOther } from "../form-posts";

// The creator's sign-in on their own pages, the same as the hotels'
// (src/app/hotel/session.ts): a session token in a cookie that only the
// server reads, needed to sign in and not for tracking. The pages read it
// with cookies(); their forms post to route handlers, which read it from the
// request and act only on the signed-in creator.

export const sessionCookie = "creator_session";
// The email typed on the sign-in page, so the code page knows it.
export const signInEmailCookie = "creator_sign_in";

export const sessionCookieOptions = () => cookieOptions("/creator", signInRules.sessionDays * 24 * 60 * 60);
export const signInEmailCookieOptions = () => cookieOptions("/creator/sign-in", signInRules.validMinutes * 60);

// The signed-in creator, for a page. Null when the device isn't signed in.
// The cookie is read before the database is opened, like the hotels': during
// `next build` that makes the page dynamic before anything opens the
// embedded database, which several build workers can't open at once.
export const currentCreator = cache(async () => {
  const token = (await cookies()).get(sessionCookie)?.value;
  const db = await getDb();
  const session = await signedInCreator(db, token);
  const creator = session && (await getCreator(db, session.creatorId));
  return session && creator ? { db, creator, email: session.email } : null;
});

// For the creator's pages: the signed-in creator, or off to the sign-in page.
export async function requireCreator() {
  const signedIn = await currentCreator();
  if (!signedIn) redirect("/creator/sign-in");
  return signedIn;
}

// The signed-in creator, for a route handler.
export async function creatorFromRequest(request: NextRequest) {
  const db = await getDb();
  const session = await signedInCreator(db, request.cookies.get(sessionCookie)?.value);
  const creator = session && (await getCreator(db, session.creatorId));
  return session && creator ? { db, creator, email: session.email } : null;
}
