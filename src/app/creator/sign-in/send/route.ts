import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { requestCreatorSignIn } from "@/server/creator-sign-in";
import { outboxMailer } from "@/server/email";
import { publicBaseUrl } from "@/server/public-url";
import { normalizeEmail } from "@/server/sign-in";
import { fromThisSite, readForm, refused, seeOther, signInEmailCookie, signInEmailCookieOptions } from "../../session";

// The sign-in page's email. The next page says the same whatever the email,
// so nobody can find out which addresses belong to creators.
export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  const field = await readForm(request);
  const email = normalizeEmail(field("email"));
  if (!email) return seeOther("/creator/sign-in", "Check the email address.");
  const db = await getDb();
  await requestCreatorSignIn(db, outboxMailer(db), { email, baseUrl: await publicBaseUrl() });
  const response = seeOther("/creator/sign-in/code");
  response.cookies.set(signInEmailCookie, email, signInEmailCookieOptions());
  return response;
}
