import Anthropic from "@anthropic-ai/sdk";
import type { Assistant } from "./assistant";
import { createClaudeAssistant } from "./claude";

export * from "./assistant";

// The AI behind creators' Instagram assistants, or null without
// ANTHROPIC_API_KEY. Then the assistant sends nothing, and the creator's
// Instagram page says why.
export function assistantFromEnv(): Assistant | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  return apiKey ? createClaudeAssistant(new Anthropic({ apiKey })) : null;
}
