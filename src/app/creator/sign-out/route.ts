import type { NextRequest } from "next/server";
import { getDb } from "@/db";
import { creatorSignOut } from "@/server/creator-sign-in";
import { fromThisSite, refused, seeOther, sessionCookie, sessionCookieOptions } from "../session";

export async function POST(request: NextRequest) {
  if (!fromThisSite(request)) return refused();
  await creatorSignOut(await getDb(), request.cookies.get(sessionCookie)?.value);
  const response = seeOther("/creator/sign-in");
  response.cookies.set(sessionCookie, "", { ...sessionCookieOptions(), maxAge: 0 });
  return response;
}
