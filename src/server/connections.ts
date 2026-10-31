import { randomBytes } from "node:crypto";
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { bookings, codes, connectRequests, connections, hotels, receivedEvents } from "@/db/schema";
import {
  type BookingSystem,
  BookingSystemError,
  type BookingSystemEvent,
  type BookingUpdate,
  type Connector,
  type Session,
} from "@/lib/booking-systems";
import { InputError, isUniqueViolation } from "./errors";
import { decrypt, encrypt } from "./secrets";

// Connecting a hotel to its booking system, keeping the hotel's codes there,
// and taking in the bookings the booking system reports. Nothing here is
// about one booking system: each one's details sit behind its Connector, in
// src/lib/booking-systems/.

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
export async function startConnecting(db: Db, connector: Connector, input: { hotelId: string; returnUrl: string }) {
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
  connector: Connector,
  input: { request: ConnectRequest; code: string; returnUrl: string },
) {
  const { hotelId, verifier } = input.request;
  const [target] = await db.select({ bookingSystem: hotels.bookingSystem }).from(hotels).where(eq(hotels.id, hotelId));
  if (target?.bookingSystem !== system) throw new InputError("This approval is for another booking system.");

  const { hotel, credentials } = await connector.finishApproval({ code: input.code, verifier, returnUrl: input.returnUrl });
  const now = new Date();
  const values = {
    bookingSystem: system,
    externalHotelId: hotel.externalHotelId,
    externalHotelName: hotel.name,
    credentials: encrypt(credentials),
    connectedAt: now,
    disconnectedAt: null,
  };
  try {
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
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // The new credentials are dropped, not revoked: revoking would disconnect
    // the Vayada hotel from the other hotel too.
    throw new InputError(`${hotel.name} is already connected to another hotel in Creator Links.`);
  }
}

// Makes the hotel's codes in its booking system, and retires there the ones
// retired here. A code that fails is tried again next time; the answer lists
// what went wrong.
export async function sendCodes(db: Db, connector: Connector, hotelId: string): Promise<string[]> {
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

// Disconnects the hotel from Creator Links' side. Its codes stop working
// first, so no guest gets a discount without a commission behind it.
export async function disconnectHotel(db: Db, connector: Connector, hotelId: string) {
  const session = await storedSession(db, hotelId);
  if (!session) return;
  const working = await db
    .select({ id: codes.id, externalId: codes.externalId })
    .from(codes)
    .where(and(eq(codes.hotelId, hotelId), isNotNull(codes.externalId), isNull(codes.externalRetiredAt)));
  for (const code of working) {
    if (code.externalId) await connector.retireCode(session, code.externalId);
    await db.update(codes).set({ externalRetiredAt: new Date() }).where(eq(codes.id, code.id));
  }
  await connector.disconnect(session);
  await markDisconnected(db, hotelId);
}

// Takes in a message from a booking system. One that arrives twice counts once.
export async function takeInEvent(db: Db, system: BookingSystem, event: BookingSystemEvent) {
  if (event.type === "other") return;
  const [connection] = await db
    .select({ hotelId: connections.hotelId })
    .from(connections)
    .where(
      and(
        eq(connections.bookingSystem, system),
        eq(connections.externalHotelId, event.externalHotelId),
        isNull(connections.disconnectedAt),
      ),
    );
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
  const values = {
    codeId: code?.id ?? null,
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
  } else if (values.codeId) {
    await db.insert(bookings).values({ hotelId, ...values });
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
async function storedSession(db: Db, hotelId: string): Promise<Session | null> {
  const [row] = await db
    .select({ credentials: connections.credentials })
    .from(connections)
    .where(and(eq(connections.hotelId, hotelId), isNull(connections.disconnectedAt)));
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
