// STAND-IN until the FACTS workspace's fact sheet is merged: the types are
// copied from the shared contract, and FACTS' file replaces this one.

export const factTopics = [
  "location", // area, address, what's nearby
  "getting_there", // airport, train, parking for arrival
  "rooms", // room types, sea view, sizes
  "breakfast",
  "pets",
  "kids",
  "parking",
  "pool_spa",
  "check_in_out", // times
  "prices", // only "from" prices, as the website shows them
  "other",
] as const;
export type FactTopic = (typeof factTopics)[number];

export type Fact = {
  topic: FactTopic;
  text: string; // one or two short sentences, in English
  sourceUrl: string | null; // the page it came from; null if the hotel typed it
  fixedByHotel: boolean; // the hotel added or changed it; a re-read never overwrites it
};

export type FactSheet = {
  hotelId: string;
  town: string | null; // like "Lisbon"; the bot uses it to tell hotels apart
  country: string | null; // like "Portugal"
  facts: Fact[];
  readAt: Date | null; // when the AI last read the website; null if never
};
