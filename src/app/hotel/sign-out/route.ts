import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { signOut } from "@/server/hotel-sign-in";
import { fromThisSite, refused, seeOther, sessionCookie, sessionCookieOptions } from "../session";

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  await signOut(await getDb(), request.cookies.get(sessionCookie)?.value);
  const response = seeOther("/hotel/sign-in");
  response.cookies.set(sessionCookie, "", { ...sessionCookieOptions(), maxAge: 0 });
  return response;
}
