import { eq, min } from "drizzle-orm";
import type { Db } from "@/db";
import { bookingEmails, hotels } from "@/db/schema";
import { systemById } from "@/lib/booking-system-finder/systems";
import {
  bookingSystems,
  connectorFor,
  connects,
  connectsWithKey,
  isBookingSystem,
  makesCodes,
} from "@/lib/booking-systems";
import type { Mailbox } from "@/lib/email-copies";
import { getConnection } from "./connections";
import { getEmailCopies, turnOffEmailCopies, turnOnEmailCopies } from "./email-copies";
import { InputError } from "./errors";
import { getHotel, type Hotel } from "./hotels";

// What a hotel sets up on its own pages (CRE-9): its website and booking
// system, then only the steps for that system. Nothing here is about one
// booking system: what each one needs comes from the finder's table
// (src/lib/booking-system-finder/systems.ts) and from its Connector.

// What the finder found on the hotel's website: the system's id, the booking
// page, and the booking page with {code} where the code goes.
export type Found = { engine: string | null; page: string | null; pageWithCode: string | null };

// The hotel says which booking system its website uses: an id from the
// finder's table, or null for one that isn't on it. When it's the one the
// finder found, the booking page the finder found is kept too.
export async function saveBookingSystem(
  db: Db,
  hotelId: string,
  input: { website: string | null; engine: string | null; found: Found | null },
) {
  const hotel = await getHotel(db, hotelId);
  if (!hotel) throw new InputError("That hotel doesn't exist.");
  const engine = input.engine === null ? null : systemById(input.engine);
  if (input.engine !== null && !engine) throw new InputError("Pick your booking system from the list.");
  // Creator Links connects to some booking systems by the same name; the
  // rest are "other", with codes made by hand.
  const bookingSystem = engine && isBookingSystem(engine.id) ? engine.id : "other";

  // Creator Links' own booking link for a system it connects to knows
  // where the code goes; for the rest, {code} in the address says it.
  const found = input.found?.engine === input.engine ? input.found : null;
  const bookingPage = webAddress(bookingSystem === "other" ? (found?.pageWithCode ?? found?.page) : found?.page);

  const connection = await getConnection(db, hotel.id);
  if (connection && !connection.disconnectedAt && bookingSystem !== hotel.bookingSystem) {
    throw new InputError(
      `You're connected to ${bookingSystems[hotel.bookingSystem]?.label ?? hotel.bookingSystem}, so this can't change here. Ask Creator Links to change it.`,
    );
  }

  await db
    .update(hotels)
    .set({
      website: input.website,
      bookingEngine: engine?.id ?? null,
      bookingSystem,
      // Without an address from the finder, the one the admin entered stays.
      ...(bookingPage ? { bookingPageUrl: bookingPage } : {}),
    })
    .where(eq(hotels.id, hotel.id));

  // Booking systems that copy booking emails get the hotel's own address.
  // Copies the admin turned on for another system stay, unless Creator Links
  // now connects to the hotel's booking system.
  if (engine?.connects === "email-copies") await turnOnEmailCopies(db, hotel.id);
  else if (bookingSystem !== "other") await turnOffEmailCopies(db, hotel.id);
}

// An http or https address as given, braces and all, or null.
function webAddress(value: string | null | undefined): string | null {
  if (!value || value.length > 2000 || !URL.canParse(value)) return null;
  return ["http:", "https:"].includes(new URL(value).protocol) ? value : null;
}

// When the first copied booking email arrived, or null.
export async function firstEmailAt(db: Db, hotelId: string): Promise<Date | null> {
  const [row] = await db
    .select({ first: min(bookingEmails.receivedAt) })
    .from(bookingEmails)
    .where(eq(bookingEmails.hotelId, hotelId));
  return row?.first ?? null;
}

// The booking system's name as the hotel knows it, or null when unknown.
export function systemLabel(hotel: Hotel): string | null {
  const engine = hotel.bookingEngine ? systemById(hotel.bookingEngine) : null;
  if (engine) return engine.label;
  return connects(hotel.bookingSystem) ? bookingSystems[hotel.bookingSystem].label : null;
}

// How the hotel tells Creator Links about its bookings, and what it does for
// that, as the bookings step shows it.
export type BookingsStep = { label: string | null } & (
  | { kind: "connected"; connectedTo: string; codesByHand: boolean }
  | { kind: "paste-key"; instructions: string; fields: { name: string; label: string }[]; codesByHand: boolean }
  | { kind: "approve" }
  // Creator Links connects to this booking system, but this server has no settings for it yet.
  | { kind: "not-ready" }
  | { kind: "email-copies"; address: string | null; copyTo: string | null; firstEmailAt: Date | null }
  | { kind: "by-hand"; bookingPage: string; fillsInCode: boolean }
);

export async function bookingsStep(db: Db, hotel: Hotel, mailbox: Mailbox | null): Promise<BookingsStep> {
  const label = systemLabel(hotel);
  if (connects(hotel.bookingSystem)) {
    const connector = connectorFor(hotel.bookingSystem);
    const codesByHand = connector === null || !makesCodes(connector);
    const connection = await getConnection(db, hotel.id);
    if (connection && !connection.disconnectedAt) {
      return { label, kind: "connected", connectedTo: connection.externalHotelName, codesByHand };
    }
    if (!connector) return { label, kind: "not-ready" };
    if (connectsWithKey(connector)) return { label, kind: "paste-key", ...connector.key, codesByHand };
    return { label, kind: "approve" };
  }

  const engine = hotel.bookingEngine ? systemById(hotel.bookingEngine) : null;
  const copies = await getEmailCopies(db, hotel.id);
  const on = copies !== null && copies.turnedOffAt === null;
  if (engine?.connects === "email-copies" || on) {
    return {
      label,
      kind: "email-copies",
      address: on && mailbox ? mailbox.addressFor(copies.token) : null,
      copyTo: engine?.copyTo ?? null,
      firstEmailAt: await firstEmailAt(db, hotel.id),
    };
  }

  // The same test as for creators' links: the code is filled in when it changes the address.
  const system = bookingSystems[hotel.bookingSystem] ?? bookingSystems.other;
  const withCode = system.bookingLink(hotel.bookingPageUrl, "CODE");
  return {
    label,
    kind: "by-hand",
    bookingPage: hotel.bookingPageUrl,
    fillsInCode: withCode !== system.bookingLink(hotel.bookingPageUrl, null),
  };
}
