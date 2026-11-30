import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { creatorSignInWithCode, creatorSignInWithLink } from "@/server/creator-sign-in";
import { normalizeEmail } from "@/server/sign-in";
import {
  fromThisSite,
  readForm,
  refused,
  seeOther,
  sessionCookie,
  sessionCookieOptions,
  signInEmailCookie,
  signInEmailCookieOptions,
} from "../../session";

// Signs the device in with the link's button or with the code. Either works
// once; then the device stays signed in for 30 days.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const field = await readForm(request);
  const db = await getDb();
  const link = field("link");
  const email = normalizeEmail(field("email"));

  const token = link
    ? await creatorSignInWithLink(db, link)
    : await creatorSignInWithCode(db, { email: email ?? "", code: field("code") });
  if (!token) {
    // The link's page then says the link doesn't work anymore.
    if (link) return seeOther(`/creator/sign-in/link/${encodeURIComponent(link)}`);
    const response = seeOther(
      "/creator/sign-in/code",
      "That code didn't work. It may be wrong, used or too old. Check the newest email, or send a new one.",
    );
    if (email) response.cookies.set(signInEmailCookie, email, signInEmailCookieOptions());
    return response;
  }

  const response = seeOther("/creator");
  response.cookies.set(sessionCookie, token, sessionCookieOptions());
  response.cookies.set(signInEmailCookie, "", { ...signInEmailCookieOptions(), maxAge: 0 });
  return response;
}
