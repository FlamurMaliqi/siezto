import type { Connector } from "./connector";
import { guesty } from "./guesty";
import { hostaway } from "./hostaway";
import { lodgify } from "./lodgify";
import { other } from "./other";
import { vayada } from "./vayada";

export * from "./connector";

// The booking systems a hotel can use. Each one's details live in its own
// file; the rest of Creator Links only uses what's here and in connector.ts.
export const bookingSystems = { vayada, lodgify, guesty, hostaway, other } satisfies Record<
  string,
  {
    label: string;
    // The hotel's booking page, with the code filled in when there is one.
    bookingLink(bookingPageUrl: string, code: string | null): string;
    // How Creator Links connects to the booking system, or null when it
    // can't. The function gives null when this server has no settings for it.
    connector: (() => Connector | null) | null;
  }
>;

export type BookingSystem = keyof typeof bookingSystems;

export const bookingSystemNames = Object.keys(bookingSystems) as BookingSystem[];

export function isBookingSystem(value: string): value is BookingSystem {
  return Object.hasOwn(bookingSystems, value);
}

// Whether Creator Links can ever connect to this booking system.
export function connects(system: string): boolean {
  return isBookingSystem(system) && bookingSystems[system].connector !== null;
}

export function connectorFor(system: string): Connector | null {
  return isBookingSystem(system) ? (bookingSystems[system].connector?.() ?? null) : null;
}
