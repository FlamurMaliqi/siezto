import { after } from "next/server";
import type { Db } from "@/db";
import { factReaderFromEnv } from "@/lib/hotel-facts";
import { getFactSheetPage, startReadingFacts } from "./hotel-facts";
import { getHotel } from "./hotels";

// Reads the hotel's website after the response, so nobody waits for it: the
// sheet shows "reading now" until it's done. False when there's no AI to
// read with (ANTHROPIC_API_KEY), the hotel has no website, or it's being
// read already.
export async function readFactsLater(db: Db, hotelId: string): Promise<boolean> {
  const reader = factReaderFromEnv();
  if (!reader) return false;
  const read = await startReadingFacts(db, hotelId, reader);
  if (!read) return false;
  after(async () => {
    const result = await read();
    if (!result.read) console.warn(`Fact sheet of hotel ${hotelId}: ${result.problem}`);
  });
  return true;
}

// After the hotel's website was saved: reads it when it changed, or when it
// was never read.
export async function readNewWebsiteLater(db: Db, hotelId: string, before: string | null): Promise<boolean> {
  const hotel = await getHotel(db, hotelId);
  if (!hotel?.website) return false;
  if (hotel.website === before && (await getFactSheetPage(db, hotelId)).triedAt) return false;
  return readFactsLater(db, hotelId);
}
