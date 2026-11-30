import { type FactTopic, factTopics } from "./fact-sheet";

// Each topic's name on the hotel's and the admin's pages.
export const topicLabels: Record<FactTopic, string> = {
  location: "Location",
  getting_there: "Getting there",
  rooms: "Rooms",
  breakfast: "Breakfast",
  pets: "Pets",
  kids: "Kids",
  parking: "Parking",
  pool_spa: "Pool and spa",
  check_in_out: "Check-in and check-out",
  prices: "Prices",
  other: "Other",
};

export function isFactTopic(value: string): value is FactTopic {
  return (factTopics as readonly string[]).includes(value);
}

// The rules for what a hotel types, so the bot gets short facts.
export const factTextLimit = 300;
export const placeLimit = 80;
