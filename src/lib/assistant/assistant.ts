import { z } from "zod";
import type { Fact } from "@/lib/hotel-facts/fact-sheet";

// The AI behind a creator's Instagram assistant (CRE-22). Creator Links only
// talks to it through this, so tests use a pretend one and the AI can change
// later. It does two things: work out which of the creator's hotels a
// follower means, and write a short answer from what Creator Links knows.
// It never writes the link or the "automatic answer" label: our code adds
// those (src/server/instagram-bot.ts).

export type HotelChoice = { id: string; name: string; town: string | null; country: string | null };

// A picture the AI looks at, like a story the follower replied to.
export type Picture = { mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; base64: string };

export type WhichHotelInput = {
  creatorName: string;
  // The creator's own hotels. Only these count.
  hotels: HotelChoice[];
  // What the follower wrote. Null when only a post is placed.
  message: string | null;
  // The post the follower commented on or shared, or the story they replied to.
  post: { caption: string | null; picture: Picture | null } | null;
  // For a story: the creator's posts from the same days.
  nearbyPosts: { caption: string; postedOn: string }[];
  // The hotel this conversation was last about, if any.
  earlierHotelId: string | null;
};

export const whichHotelSchema = z.object({
  aboutAPlaceToStay: z
    .boolean()
    .describe(
      "False if the message isn't about a hotel or a place to stay at all, like a compliment, a question about clothes or a personal chat. True otherwise, including when it's unclear which hotel.",
    ),
  hotelIds: z
    .array(z.string())
    .describe(
      "The ids, copied from the list of the creator's hotels, of the hotels the follower could mean, most likely first. One id when it's clear. Empty if none of the listed hotels fits.",
    ),
  sure: z
    .boolean()
    .describe("True only if exactly one listed hotel fits and the message, post, picture or conversation clearly points to it."),
  language: z
    .string()
    .describe("The language of the follower's message, as a two-letter code like en, de, pt or es. en when there's no message."),
});

export type WhichHotel = z.infer<typeof whichHotelSchema>;

export type AnswerInput = {
  creatorName: string;
  // What the follower asked: one message, or a few in a row.
  message: string;
  hotel: {
    name: string;
    town: string | null;
    country: string | null;
    // From the hotel's fact sheet (src/lib/hotel-facts). Empty if there's none.
    facts: Fact[];
    // What the creator wrote about the hotel, like "ask for the sea view".
    tips: string | null;
    discountPercent: number;
    perk: string | null;
    code: string | null;
  };
};

// The longest answer the AI may write. Instagram takes 1,000 characters,
// and the link and the label come on top.
export const answerMaxLength = 600;

export const answerSchema = z.object({
  answer: z
    .string()
    .nullable()
    .describe(
      `The reply to send, in the follower's language, at most ${answerMaxLength} characters, plain text without links. Null if you can't answer the question from the facts given.`,
    ),
  sure: z.boolean().describe("True only if every part of the answer comes straight from the facts given and answers what was asked."),
  why: z
    .string()
    .nullable()
    .describe("If there's no answer or you're not sure: why, in a few plain words for the creator. Otherwise null."),
});

export type Answer = z.infer<typeof answerSchema>;

export type Assistant = {
  whichHotel(input: WhichHotelInput): Promise<WhichHotel>;
  answer(input: AnswerInput): Promise<Answer>;
};

// The AI couldn't help, safe to show the creator as is. The message then
// waits on the creator's list.
export class AssistantError extends Error {}
