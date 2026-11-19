import { randomBytes } from "node:crypto";
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, codes, connectRequests, connections, hotels, receivedEvents } from "@/db/schema";
import {
  type ApprovalConnector,
  type BookingSystem,
  BookingSystemError,
  type BookingSystemEvent,
  type BookingUpdate,
  type ConnectedHotel,
  type Connector,
  type KeyConnector,
  makesCodes,
  type Session,
} from "@/lib/booking-systems";
import { InputError, isUniqueViolation, isUuid } from "./errors";
import { decrypt, encrypt } from "./secrets";

// Connecting a hotel to its booking system, keeping the hotel's codes there,
// and taking in the bookings the booking system reports. Nothing here is
// about one booking system: each one's details sit behind its Connector, in
// src/lib/booking-systems/. A hotel connects either on the booking system's
// approval page or by pasting a key from it.

// How long the hotel has to approve Creator Links on the booking system's page.
const approvalTimeMs = 30 * 60 * 1000;
// Catching up asks for a little more than the gap, in case the clocks differ.
const catchUpOverlapMs = 10 * 60 * 1000;

export type ConnectRequest = typeof connectRequests.$inferSelect;

// The connection as the admin shows it, without the credentials.
export async function getConnection(db: Db, hotelId: string) {
  const [row] = await db
    .select({
      externalHotelName: connections.externalHotelName,
      connectedAt: connections.connectedAt,
      disconnectedAt: connections.disconnectedAt,
      caughtUpAt: connections.caughtUpAt,
    })
    .from(connections)
    .where(eq(connections.hotelId, hotelId));
  return row ?? null;
}

export async function listConnectedHotels(db: Db) {
  return db
    .select({ hotelId: connections.hotelId, bookingSystem: connections.bookingSystem })
    .from(connections)
    .where(isNull(connections.disconnectedAt));
}

// Connecting, step 1: where to send the hotel to approve Creator Links.
export async function startConnecting(db: Db, connector: ApprovalConnector, input: { hotelId: string; returnUrl: string }) {
  const state = randomBytes(24).toString("base64url");
  const { url, verifier } = connector.approvalUrl({ state, returnUrl: input.returnUrl });
  // Approvals nobody finished are dropped along the way.
  await db.delete(connectRequests).where(sql`${connectRequests.createdAt} < now() - interval '1 day'`);
  await db.insert(connectRequests).values({ state, hotelId: input.hotelId, verifier });
  return url;
}

// Step 2: the hotel is back. Each approval counts once, and only for a while.
export async function takeConnectRequest(db: Db, state: string): Promise<ConnectRequest | null> {
  const [request] = await db.delete(connectRequests).where(eq(connectRequests.state, state)).returning();
  return request && request.createdAt.getTime() > Date.now() - approvalTimeMs ? request : null;
}

// Step 3: turns the approval into credentials and keeps them.
export async function completeConnection(
  db: Db,
  system: BookingSystem,
  connector: ApprovalConnector,
  input: { request: ConnectRequest; code: string; returnUrl: string },
) {
  const { hotelId, verifier } = input.request;
  if (!(await usesSystem(db, hotelId, system))) throw new InputError("This approval is for another booking system.");

  const connected = await connector.finishApproval({ code: input.code, verifier, returnUrl: input.returnUrl });
  try {
    await keepConnection(db, system, hotelId, connected);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // The new credentials are dropped, not revoked: revoking would disconnect
    // the Vayada hotel from the other hotel too.
    throw new InputError(`${connected.hotel.name} is already connected to another hotel in Creator Links.`);
  }
}

// Connecting with a key the hotel pasted: the connector checks it, and has
// the booking system send updates to `webhookUrl`, the hotel's own address.
export async function connectWithKey(
  db: Db,
  system: BookingSystem,
  connector: KeyConnector,
  input: { hotelId: string; values: Record<string, string>; webhookUrl: string },
) {
  if (!(await usesSystem(db, input.hotelId, system))) throw new InputError("This hotel uses another booking system.");
  const values: Record<string, string> = {};
  for (const field of connector.key.fields) {
    values[field.name] = input.values[field.name]?.trim() ?? "";
    if (!values[field.name]) throw new InputError(`Paste the ${field.label}.`);
  }

  const connected = await connector.connectWithKey({ values, webhookUrl: input.webhookUrl });
  try {
    await keepConnection(db, system, input.hotelId, connected);
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Undoes what connecting set up, such as the webhooks to this hotel's
    // address. The key itself stays the other hotel's.
    await connector
      .disconnect({ credentials: connected.credentials, save: async () => {} })
      .catch((problem: unknown) => {
        if (!(problem instanceof BookingSystemError)) throw problem;
      });
    throw new InputError(`${connected.hotel.name} is already connected to another hotel in Creator Links.`);
  }
}

async function usesSystem(db: Db, hotelId: string, system: BookingSystem): Promise<boolean> {
  const [hotel] = await db.select({ bookingSystem: hotels.bookingSystem }).from(hotels).where(eq(hotels.id, hotelId));
  return hotel?.bookingSystem === system;
}

// Keeps a new connection's credentials, encrypted.
async function keepConnection(
  db: Db,
  system: BookingSystem,
  hotelId: string,
  { hotel, credentials }: { hotel: ConnectedHotel; credentials: string },
) {
  const now = new Date();
  const values = {
    bookingSystem: system,
    externalHotelId: hotel.externalHotelId,
    externalHotelName: hotel.name,
    credentials: encrypt(credentials),
    connectedAt: now,
    disconnectedAt: null,
  };
  await db.transaction(async (tx) => {
    // Connecting again keeps caughtUpAt, so catching up also covers the time in between.
    await tx
      .insert(connections)
      .values({ hotelId, ...values, caughtUpAt: now })
      .onConflictDoUpdate({ target: connections.hotelId, set: values });
    // The booking system knows best where the hotel's booking page is.
    if (hotel.bookingPageUrl && URL.canParse(hotel.bookingPageUrl)) {
      await tx
        .update(hotels)
        .set({ bookingPageUrl: new URL(hotel.bookingPageUrl).origin })
        .where(eq(hotels.id, hotelId));
    }
  });
}

// Makes the hotel's codes in its booking system, and retires there the ones
// retired here. A code that fails is tried again next time; the answer lists
// what went wrong. Where the booking system can't make codes, the hotel
// makes them there by hand, and this does nothing.
export async function sendCodes(db: Db, connector: Connector, hotelId: string): Promise<string[]> {
  if (!makesCodes(connector)) return [];
  const session = await storedSession(db, hotelId);
  if (!session) return [];
  const pending = await db
    .select({
      id: codes.id,
      code: codes.code,
      retiredAt: codes.retiredAt,
      externalId: codes.externalId,
      discountPercent: hotels.discountPercent,
    })
    .from(codes)
    .innerJoin(hotels, eq(hotels.id, codes.hotelId))
    .where(
      and(
        eq(codes.hotelId, hotelId),
        or(
          // Active here, but missing there or stopped.
          and(isNull(codes.retiredAt), or(isNull(codes.externalId), isNotNull(codes.externalRetiredAt))),
          // Retired here, but still working there.
          and(isNotNull(codes.retiredAt), isNotNull(codes.externalId), isNull(codes.externalRetiredAt)),
        ),
      ),
    );

  const problems = new Set<string>();
  for (const code of pending) {
    try {
      if (code.retiredAt === null) {
        const externalId = await connector.createCode(session, {
          code: code.code,
          discountPercent: code.discountPercent,
          ourId: code.id,
        });
        await db.update(codes).set({ externalId, externalRetiredAt: null }).where(eq(codes.id, code.id));
      } else if (code.externalId) {
        await connector.retireCode(session, code.externalId);
        await db.update(codes).set({ externalRetiredAt: new Date() }).where(eq(codes.id, code.id));
      }
    } catch (error) {
      if (!(error instanceof BookingSystemError)) throw error;
      problems.add(error.message);
    }
  }
  return [...problems];
}

// Disconnects the hotel from Creator Links' side. The codes Creator Links
// made stop working first, so no guest gets a discount without a commission
// behind it. Codes the hotel made by hand, it retires there by hand.
export async function disconnectHotel(db: Db, connector: Connector, hotelId: string) {
  const session = await storedSession(db, hotelId);
  if (!session) return;
  if (makesCodes(connector)) {
    const working = await db
      .select({ id: codes.id, externalId: codes.externalId })
      .from(codes)
      .where(and(eq(codes.hotelId, hotelId), isNotNull(codes.externalId), isNull(codes.externalRetiredAt)));
    for (const code of working) {
      if (code.externalId) await connector.retireCode(session, code.externalId);
      await db.update(codes).set({ externalRetiredAt: new Date() }).where(eq(codes.id, code.id));
    }
  }
  await connector.disconnect(session);
  await markDisconnected(db, hotelId);
}

// Takes in a message sent to a hotel's own webhook address: the connector
// checks it with that hotel's credentials, and may look the booking up.
export async function takeInHotelMessage(
  db: Db,
  system: BookingSystem,
  connector: Connector,
  hotelId: string,
  request: Request,
): Promise<"taken" | "not connected" | "refused"> {
  const session = isUuid(hotelId) ? await storedSession(db, hotelId, system) : null;
  if (!session) return "not connected";
  const event = await connector.readEvent(request, session);
  if (!event) return "refused";
  await takeInEvent(db, system, event, hotelId);
  return "taken";
}

// Takes in a message from a booking system. One that arrives twice counts
// once. A message to a hotel's own address is for that hotel; any other
// message says which hotel it's about.
export async function takeInEvent(db: Db, system: BookingSystem, event: BookingSystemEvent, hotelId?: string) {
  if (event.type === "other") return;
  const hotel = hotelId
    ? eq(connections.hotelId, hotelId)
    : event.externalHotelId
      ? eq(connections.externalHotelId, event.externalHotelId)
      : null;
  if (!hotel) return;
  const [connection] = await db
    .select({ hotelId: connections.hotelId })
    .from(connections)
    .where(and(eq(connections.bookingSystem, system), hotel, isNull(connections.disconnectedAt)));
  // A hotel that isn't connected (anymore) has nothing to update.
  if (!connection) return;

  await db.transaction(async (tx) => {
    const [isNew] = await tx
      .insert(receivedEvents)
      .values({ bookingSystem: system, eventId: event.eventId })
      .onConflictDoNothing()
      .returning();
    if (!isNew) return;
    if (event.type === "booking") await saveBooking(tx, connection.hotelId, system, event.booking);
    else await markDisconnected(tx, connection.hotelId);
  });
}

// Fetches the bookings the booking system changed since the last catch-up,
// in case an update got lost on the way. Answers how many it fetched.
export async function catchUp(db: Db, connector: Connector, hotelId: string): Promise<number> {
  const [connection] = await db
    .select({ bookingSystem: connections.bookingSystem, caughtUpAt: connections.caughtUpAt })
    .from(connections)
    .where(and(eq(connections.hotelId, hotelId), isNull(connections.disconnectedAt)));
  const session = await storedSession(db, hotelId);
  if (!connection || !session) throw new InputError("This hotel isn't connected.");

  const startedAt = new Date();
  const since = new Date(connection.caughtUpAt.getTime() - catchUpOverlapMs);
  const updates = await connector.bookingsChangedSince(session, since);
  for (const update of updates) {
    await db.transaction((tx) => saveBooking(tx, hotelId, connection.bookingSystem, update));
  }
  await db.update(connections).set({ caughtUpAt: startedAt }).where(eq(connections.hotelId, hotelId));
  return updates.length;
}

// Saves a booking as the booking system reports it.
async function saveBooking(db: Db, hotelId: string, system: BookingSystem, update: BookingUpdate) {
  // A booking counts for a creator only with that creator's code.
  const [code] = update.code
    ? await db
        .select({ id: codes.id })
        .from(codes)
        .where(and(eq(codes.hotelId, hotelId), eq(codes.code, update.code.toUpperCase())))
    : [];
  // When the update doesn't say which code, the booking keeps its code.
  const codeId = update.code === undefined ? undefined : (code?.id ?? null);
  const values = {
    codeId,
    reference: update.reference,
    externalId: update.bookingId,
    version: update.version,
    checkIn: update.checkIn,
    checkOut: update.checkOut,
    amountCents: update.amountCents,
    extrasCents: update.extrasCents,
    currency: update.currency,
    status: update.status,
    source: system,
  };

  // The booking as reported before, or as entered by hand with the same reference.
  const [existing] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.hotelId, hotelId),
        or(
          eq(bookings.externalId, update.bookingId),
          and(isNull(bookings.externalId), eq(bookings.reference, update.reference)),
        ),
      ),
    )
    .orderBy(sql`${bookings.externalId} is null`);
  if (existing) {
    // Updates can arrive out of order: an older one changes nothing.
    await db
      .update(bookings)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(bookings.id, existing.id), or(isNull(bookings.version), sql`${bookings.version} < ${update.version}`)));
  } else if (codeId) {
    await db.insert(bookings).values({ hotelId, ...values, codeId });
  }
}

async function markDisconnected(db: Db, hotelId: string) {
  await db
    .update(connections)
    .set({ disconnectedAt: new Date(), credentials: null })
    .where(and(eq(connections.hotelId, hotelId), isNull(connections.disconnectedAt)));
  // The codes aren't Creator Links' to manage there anymore.
  await db
    .update(codes)
    .set({ externalRetiredAt: new Date() })
    .where(and(eq(codes.hotelId, hotelId), isNotNull(codes.externalId), isNull(codes.externalRetiredAt)));
}

// The hotel's stored credentials, stored again whenever the connector renews them.
async function storedSession(db: Db, hotelId: string, system?: BookingSystem): Promise<Session | null> {
  const [row] = await db
    .select({ credentials: connections.credentials })
    .from(connections)
    .where(
      and(
        eq(connections.hotelId, hotelId),
        isNull(connections.disconnectedAt),
        system ? eq(connections.bookingSystem, system) : undefined,
      ),
    );
  if (!row?.credentials) return null;
  const session: Session = {
    credentials: decrypt(row.credentials),
    async save(renewed) {
      session.credentials = renewed;
      await db.update(connections).set({ credentials: encrypt(renewed) }).where(eq(connections.hotelId, hotelId));
    },
  };
  return session;
}
