import { type FactReading, FactReadingError, type PagesToRead, type WebsiteFactsReader } from "@/lib/hotel-facts";

// A pretend AI for tests: it answers what a careful reader finds on the
// pretend website, or what `answer` says. `down` makes it fail like an AI
// that can't be reached.
export function fakeFactReader(answer: FactReading | ((input: PagesToRead) => FactReading) = alpinaReading) {
  const state = { down: false, read: [] as PagesToRead[] };
  const reader: WebsiteFactsReader = {
    async read(input) {
      state.read.push(input);
      if (state.down) throw new FactReadingError("The AI answered with error 529. Try again later.");
      return typeof answer === "function" ? answer(input) : answer;
    },
  };
  return { reader, state };
}

// What a careful reader finds on Hotel Alpina's pretend website
// (alpinaWebsite in pretend-hotel-websites.ts). The pages are numbered as
// they're read: 1 the home page, then the location, the rooms, the
// questions, food and dogs.
export const alpinaReading: FactReading = {
  town: "Zermatt",
  country: "Switzerland",
  facts: [
    { topic: "location", text: "Hotel Alpina is at Dorfstrasse 12, in the centre of Zermatt, facing the Matterhorn.", page: 1 },
    { topic: "getting_there", text: "It's a 5-minute walk from Zermatt station.", page: 2 },
    { topic: "getting_there", text: "Zermatt is car-free: guests park at the Matterhorn Terminal in Täsch and take the 12-minute shuttle train.", page: 2 },
    { topic: "rooms", text: "Double rooms with a Matterhorn view, and junior suites with a balcony.", page: 3 },
    { topic: "prices", text: "Double rooms from CHF 220 a night, junior suites from CHF 340 a night.", page: 3 },
    { topic: "check_in_out", text: "Check-in from 3 pm, check-out by 11 am.", page: 4 },
    { topic: "breakfast", text: "The breakfast buffet is included in the room price.", page: 4 },
    { topic: "breakfast", text: "Breakfast is served from 7 to 10:30 am, with local produce.", page: 5 },
    { topic: "pets", text: "Dogs are welcome for CHF 20 a night.", page: 6 },
  ],
};
