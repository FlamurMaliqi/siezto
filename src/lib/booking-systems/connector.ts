import type { BookingStatus } from "@/db/schema";

// What every booking system Creator Links connects to has to do: let a hotel
// connect once, make and retire codes where it can, and report the bookings
// that used them. Creator Links only talks to booking systems through this, so
// Mews and the others can plug in the same way Vayada does.

// A booking as the booking system reports it, in Creator Links' terms.
export type BookingUpdate = {
  // The booking system's id and reference for the booking.
  bookingId: string;
  reference: string;
  // Goes up with each change, so an older update that arrives late changes nothing.
  version: number;
  status: BookingStatus;
  // The code the booking used, or null when it was taken off the booking.
  // Left out when this update doesn't say: then the booking keeps the code
  // Creator Links knows, and a booking Creator Links doesn't have yet is skipped.
  code?: string | null;
  checkIn: string;
  checkOut: string;
  currency: string;
  // What the guest pays after the discount, and the part of it for extras.
  amountCents: number;
  extrasCents: number;
};

// A message from the booking system to Creator Links' webhook address. A
// message sent to a hotel's own address doesn't need to say which hotel.
export type BookingSystemEvent =
  | { type: "booking"; eventId: string; externalHotelId?: string; booking: BookingUpdate }
  | { type: "disconnected"; eventId: string; externalHotelId?: string }
  // Anything Creator Links doesn't use.
  | { type: "other" };

// What lets the connector act for one hotel. Only the connector reads the
// credentials; Creator Links stores them encrypted, and stores them again
// when the connector renews them.
export type Session = {
  credentials: string;
  save(credentials: string): Promise<void>;
};

// The booking system's name for the hotel, once connected.
export type ConnectedHotel = { externalHotelId: string; name: string; bookingPageUrl: string | null };

// What every connector does, however the hotel connects.
type ConnectorBase = {
  disconnect(session: Session): Promise<void>;
  // Makes a code in the booking system and answers with its id there.
  // Booking systems that can't make codes leave out both createCode and
  // retireCode: the hotel then makes each code there by hand, and the
  // bookings still come in by themselves.
  createCode?(session: Session, code: { code: string; discountPercent: number; ourId: string }): Promise<string>;
  retireCode?(session: Session, externalCodeId: string): Promise<void>;
  // Reads a message sent to the webhook address. Null when it doesn't really
  // come from the booking system. A message sent to a hotel's own address
  // comes with that hotel's session, to check it and to look things up.
  readEvent(request: Request, session?: Session): Promise<BookingSystemEvent | null>;
  // Every booking with Creator Links' codes that changed since then.
  bookingsChangedSince(session: Session, since: Date): Promise<BookingUpdate[]>;
};

// The hotel approves Creator Links on the booking system's own page.
export type ApprovalConnector = ConnectorBase & {
  // Where to send the hotel to approve Creator Links. The verifier is kept
  // until the hotel comes back to `returnUrl`.
  approvalUrl(input: { state: string; returnUrl: string }): { url: string; verifier: string };
  // After the hotel approved: which hotel it is, and the credentials to keep.
  finishApproval(input: { code: string; verifier: string; returnUrl: string }): Promise<{
    hotel: ConnectedHotel;
    credentials: string;
  }>;
};

// The hotel copies a key from its booking system and pastes it into Creator
// Links, once.
export type KeyConnector = ConnectorBase & {
  key: {
    // One line on where the hotel finds it, shown above the form.
    instructions: string;
    // What the hotel pastes: one field, or more, like an account id and a key.
    fields: { name: string; label: string }[];
  };
  // Checks the pasted values with the booking system, and has it send
  // booking updates to `webhookUrl`, an address only for this hotel. The
  // connector may add a query to it, for example to make several addresses.
  connectWithKey(input: { values: Record<string, string>; webhookUrl: string }): Promise<{
    hotel: ConnectedHotel;
    credentials: string;
  }>;
};

export type Connector = ApprovalConnector | KeyConnector;

// A connector that makes and retires codes in its booking system.
export type MakesCodes = Required<Pick<ConnectorBase, "createCode" | "retireCode">>;

export function connectsWithKey(connector: Connector): connector is KeyConnector {
  return "connectWithKey" in connector;
}

// Whether Creator Links makes and retires the codes in the booking system,
// or the hotel does it there by hand.
export function makesCodes(connector: Connector): connector is Connector & MakesCodes {
  return connector.createCode !== undefined && connector.retireCode !== undefined;
}

// A problem with the booking system, safe to show in the admin as is.
export class BookingSystemError extends Error {}
