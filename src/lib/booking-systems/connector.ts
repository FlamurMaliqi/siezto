import type { BookingStatus } from "@/db/schema";

// What every booking system Creator Links connects to has to do: let a hotel
// connect once, make and retire codes, and report the bookings that used
// them. Creator Links only talks to booking systems through this, so Mews and
// the others can plug in the same way Vayada does.

// A booking as the booking system reports it, in Creator Links' terms.
export type BookingUpdate = {
  // The booking system's id and reference for the booking.
  bookingId: string;
  reference: string;
  // Goes up with each change, so an older update that arrives late changes nothing.
  version: number;
  status: BookingStatus;
  // The code the booking used, or null when it was taken off the booking.
  code: string | null;
  checkIn: string;
  checkOut: string;
  currency: string;
  // What the guest pays after the discount, and the part of it for extras.
  amountCents: number;
  extrasCents: number;
};

// A message from the booking system to Creator Links' webhook address.
export type BookingSystemEvent =
  | { type: "booking"; eventId: string; externalHotelId: string; booking: BookingUpdate }
  | { type: "disconnected"; eventId: string; externalHotelId: string }
  // Anything Creator Links doesn't use.
  | { type: "other" };

// What lets the connector act for one hotel. Only the connector reads the
// credentials; Creator Links stores them encrypted, and stores them again
// when the connector renews them.
export type Session = {
  credentials: string;
  save(credentials: string): Promise<void>;
};

export type Connector = {
  // Where to send the hotel to approve Creator Links. The verifier is kept
  // until the hotel comes back to `returnUrl`.
  approvalUrl(input: { state: string; returnUrl: string }): { url: string; verifier: string };
  // After the hotel approved: which hotel it is, and the credentials to keep.
  finishApproval(input: { code: string; verifier: string; returnUrl: string }): Promise<{
    hotel: { externalHotelId: string; name: string; bookingPageUrl: string | null };
    credentials: string;
  }>;
  disconnect(session: Session): Promise<void>;
  // Makes a code in the booking system and answers with its id there.
  createCode(session: Session, code: { code: string; discountPercent: number; ourId: string }): Promise<string>;
  retireCode(session: Session, externalCodeId: string): Promise<void>;
  // Reads a message sent to the webhook address. Null when it doesn't really
  // come from the booking system.
  readEvent(request: Request): Promise<BookingSystemEvent | null>;
  // Every booking with Creator Links' codes that changed since then.
  bookingsChangedSince(session: Session, since: Date): Promise<BookingUpdate[]>;
};

// A problem with the booking system, safe to show in the admin as is.
export class BookingSystemError extends Error {}
