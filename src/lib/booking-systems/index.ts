import type { Connector } from "./connector";
import { vayada } from "./vayada";

export * from "./connector";

// The booking systems a hotel can use. Each one's details live in its own
// file; the rest of Creator Links only uses what's here and in connector.ts.
export const bookingSystems = { vayada } satisfies Record<
  string,
  {
    label: string;
    // The hotel's booking page with the code filled in.
    bookingLink(bookingPageUrl: string, code: string): string;
    // How Creator Links connects to the booking system. Null when this
    // server has no settings for it.
    connector(): Connector | null;
  }
>;

export type BookingSystem = keyof typeof bookingSystems;

export const bookingSystemNames = Object.keys(bookingSystems) as BookingSystem[];

export function isBookingSystem(value: string): value is BookingSystem {
  return Object.hasOwn(bookingSystems, value);
}

export function connectorFor(system: string): Connector | null {
  return isBookingSystem(system) ? bookingSystems[system].connector() : null;
}
