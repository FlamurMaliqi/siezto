import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { outboxMailer } from "@/server/email";
import { normalizeEmail, requestSignIn } from "@/server/hotel-sign-in";
import { publicBaseUrl } from "@/server/public-url";
import { fromThisSite, readForm, refused, seeOther, signInEmailCookie, signInEmailCookieOptions } from "../../session";

// The sign-in page's email. The next page says the same whatever the email,
// so nobody can find out which addresses belong to hotels.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const field = await readForm(request);
  const email = normalizeEmail(field("email"));
  if (!email) return seeOther("/hotel/sign-in", "Check the email address.");
  const db = await getDb();
  await requestSignIn(db, outboxMailer(db), { email, baseUrl: await publicBaseUrl() });
  const response = seeOther("/hotel/sign-in/code");
  response.cookies.set(signInEmailCookie, email, signInEmailCookieOptions());
  return response;
}
