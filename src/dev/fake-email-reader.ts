import Anthropic from "@anthropic-ai/sdk";
import { type BookingEmailReader, type EmailReading, EmailReadingError, type EmailToRead } from "@/lib/email-copies";
import type { SampleEmail } from "./sample-booking-emails";

// A pretend AI for tests: it answers what a careful reader finds in each
// sample email, found by its subject. `down` makes it fail like an AI that
// can't be reached.
export function fakeEmailReader(samples: SampleEmail[]) {
  const state = { down: false, read: [] as EmailToRead[] };
  const reader: BookingEmailReader = {
    async read(email) {
      state.read.push(email);
      if (state.down) throw new EmailReadingError("The AI answered with error 529. It reads the email again later.");
      const sample = samples.find((item) => item.subject === email.subject);
      if (!sample) throw new EmailReadingError("The pretend AI doesn't know this email.", false);
      return sample.reading;
    },
  };
  return { reader, state };
}

// A pretend Claude Messages API, for testing the real Claude reader (and the
// Instagram assistant): each request gets `answer`'s reading as JSON text,
// or its error status.
export function fakeClaude<T extends object = EmailReading>(
  answer: (body: Record<string, unknown>) => T | { status: number } | { refusal: true },
) {
  const requests: Record<string, unknown>[] = [];
  const client = new Anthropic({
    apiKey: "fake-key",
    maxRetries: 0,
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requests.push(body);
      const result = answer(body);
      if ("status" in result) {
        return Response.json(
          { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
          { status: result.status },
        );
      }
      const refused = "refusal" in result;
      return Response.json({
        id: "msg_fake",
        type: "message",
        role: "assistant",
        model: body.model,
        content: refused ? [] : [{ type: "text", text: JSON.stringify(result) }],
        stop_reason: refused ? "refusal" : "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 1200, output_tokens: 150 },
      });
    },
  });
  return { client, requests };
}
