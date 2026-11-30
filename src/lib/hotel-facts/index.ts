import Anthropic from "@anthropic-ai/sdk";
import { createClaudeFactReader } from "./claude";
import type { WebsiteFactsReader } from "./reader";

export * from "./fact-sheet";
export * from "./reader";
export * from "./topics";
export * from "./website";

// The AI that reads hotels' websites, or null without ANTHROPIC_API_KEY.
export function factReaderFromEnv(): WebsiteFactsReader | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  return apiKey ? createClaudeFactReader(new Anthropic({ apiKey })) : null;
}
