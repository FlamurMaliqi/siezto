import { z } from "zod";
import { type FactTopic, factTopics } from "./fact-sheet";
import type { WebsitePage } from "./website";

// What an AI writes down from a hotel's website. Creator Links only talks to
// the AI through this, so tests use a pretend reader and the AI can change
// later.

// The AI's answer, in the shape it has to answer in.
export const factReadingSchema = z.object({
  town: z
    .string()
    .nullable()
    .describe("The town or city the hotel is in, in English, like Lisbon. Null if the website doesn't say."),
  country: z.string().nullable().describe("The country the hotel is in, in English, like Portugal. Null if the website doesn't say."),
  facts: z
    .array(
      z.object({
        // Checked by Creator Links rather than the schema: a fact with another
        // topic is left out, instead of the whole answer failing.
        topic: z
          .string()
          .describe(
            `One of ${factTopics.join(", ")}. location: the area, the address and what's nearby. getting_there: from the airport or the station, by car or on foot. rooms: room types, views, sizes, beds. breakfast: whether it's included, when and where. pets: whether pets are allowed and on what terms. kids: children, cots, family rooms. parking: whether there's parking and what it costs. pool_spa: pool, spa, sauna, gym. check_in_out: check-in and check-out times. prices: only \"from\" prices as the website shows them. other: anything else a guest might ask about.`,
          ),
        text: z.string().describe("The fact in one or two short sentences of plain English."),
        page: z.number().int().describe("The number of the page the fact came from, like 2 for <page number=\"2\">."),
      }),
    )
    .describe("The facts, each said once. Empty if the pages say nothing a guest would ask about."),
});

export type FactReading = z.infer<typeof factReadingSchema>;

// What the AI gets: the hotel's name, its pages in order, and what the hotel
// wrote or removed itself, so the AI doesn't say it again.
export type PagesToRead = {
  hotelName: string;
  pages: WebsitePage[];
  hotelFacts: { topic: FactTopic; text: string }[];
  removedFacts: { topic: FactTopic; text: string }[];
};

export type WebsiteFactsReader = {
  read(input: PagesToRead): Promise<FactReading>;
};

// The AI couldn't read the website, safe to show the hotel as is.
export class FactReadingError extends Error {}
