import Anthropic from "@anthropic-ai/sdk";
import { createClaudeReader } from "./claude";
import type { Mailbox } from "./mailbox";
import { createPostmarkMailbox } from "./postmark";
import type { BookingEmailReader } from "./reader";

export * from "./mailbox";
export * from "./reader";

// The mailbox this server's settings point at, or null without them.
export function mailboxFromEnv(): Mailbox | null {
  const inboundAddress = process.env.POSTMARK_INBOUND_ADDRESS;
  if (!inboundAddress) return null;
  return createPostmarkMailbox({
    inboundAddress,
    serverToken: process.env.POSTMARK_SERVER_TOKEN || null,
    webhookPassword: process.env.POSTMARK_WEBHOOK_PASSWORD || null,
    apiUrl: process.env.POSTMARK_API_URL,
  });
}

// The AI that reads the emails, or null without ANTHROPIC_API_KEY.
export function readerFromEnv(): BookingEmailReader | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  return apiKey ? createClaudeReader(new Anthropic({ apiKey })) : null;
}
