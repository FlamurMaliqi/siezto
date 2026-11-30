import type { Db } from "@/db";
import type { FactSheet } from "@/lib/hotel-facts/fact-sheet";

// STAND-IN until the FACTS workspace's fact sheet is merged: it knows no
// facts yet. FACTS' file replaces this one, with the same signature.

// The hotel's fact sheet, or null if nothing was read or typed yet.
export async function getFactSheet(_db: Db, _hotelId: string): Promise<FactSheet | null> {
  return null;
}
