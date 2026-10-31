import { getDb } from "@/db";
import { connectorFor } from "@/lib/booking-systems";
import { catchUp, listConnectedHotels } from "@/server/connections";

// Fetches the bookings each connected hotel's booking system changed since
// the last catch-up, in case an update got lost. Meant to run once a day,
// against the database at DATABASE_URL. The laptop database can't be shared
// with a running app, so on a laptop the admin's button does this instead.
if (!process.env.DATABASE_URL) {
  console.error("Set DATABASE_URL. On a laptop, use the hotel page's button instead.");
  process.exit(1);
}

const db = await getDb();
let failures = 0;
for (const { hotelId, bookingSystem } of await listConnectedHotels(db)) {
  try {
    const connector = connectorFor(bookingSystem);
    if (!connector) throw new Error(`${bookingSystem} isn't set up here.`);
    console.log(`${hotelId}: ${await catchUp(db, connector, hotelId)} bookings fetched`);
  } catch (error) {
    failures++;
    console.error(`${hotelId}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
process.exit(failures > 0 ? 1 : 0);
