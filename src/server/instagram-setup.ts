import type { Db } from "@/db";
import { assistantFromEnv } from "@/lib/assistant";
import { instagramFromEnv } from "@/lib/instagram";
import type { BotDeps } from "./instagram-bot";
import { getFactSheet } from "./hotel-facts";

// The assistant as this server's settings say, or null when Instagram isn't
// set up. Without ANTHROPIC_API_KEY it has no AI, and sends nothing.
export function botFromEnv(baseUrl: string): BotDeps | null {
  const instagram = instagramFromEnv();
  if (!instagram) return null;
  return { instagram, assistant: assistantFromEnv(), facts: (db: Db, hotelId: string) => getFactSheet(db, hotelId), baseUrl };
}
