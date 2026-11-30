import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { codes, creators, hotels, links } from "@/db/schema";
import { bookingSystems, isBookingSystem } from "@/lib/booking-systems";
import { countAnswerClick } from "./instagram";
import { InputError, isUuid } from "./errors";

// Gives a creator a link and a code at a hotel.
export async function addCreatorToHotel(
  db: Db,
  input: { hotelId: string; creatorId: string; slug: string; code: string },
) {
  return db.transaction(async (tx) => {
    const [link] = await tx
      .insert(links)
      .values({ hotelId: input.hotelId, creatorId: input.creatorId, slug: input.slug })
      .returning();
    await tx.insert(codes).values({ linkId: link.id, hotelId: input.hotelId, code: input.code });
    return link;
  });
}

// Retires the link's current code, for example after it leaked to a coupon
// site, and puts a new one behind the same link.
export async function replaceCode(db: Db, input: { hotelId: string; linkId: string; code: string }) {
  await db.transaction(async (tx) => {
    const [link] = isUuid(input.linkId)
      ? await tx
          .select()
          .from(links)
          .where(and(eq(links.id, input.linkId), eq(links.hotelId, input.hotelId)))
      : [];
    if (!link) throw new InputError("That link doesn't exist.");
    await tx
      .update(codes)
      .set({ retiredAt: sql`now()` })
      .where(and(eq(codes.linkId, link.id), isNull(codes.retiredAt)));
    await tx.insert(codes).values({ linkId: link.id, hotelId: link.hotelId, code: input.code });
  });
}

export async function listLinksForHotel(db: Db, hotelId: string) {
  return db
    .select({
      id: links.id,
      slug: links.slug,
      clicks: links.clicks,
      creatorId: links.creatorId,
      creatorName: creators.name,
      code: codes.code,
      // Whether the code works in the hotel's booking system, once connected.
      codeSent: sql<boolean>`${codes.externalId} is not null and ${codes.externalRetiredAt} is null`.mapWith(Boolean),
      // Plain SQL for the same reason as in listHotels.
      bookingCount: sql<number>`(select count(*) from bookings b join codes c on c.id = b.code_id where c.link_id = links.id)`.mapWith(Number),
    })
    .from(links)
    .innerJoin(creators, eq(creators.id, links.creatorId))
    .leftJoin(codes, and(eq(codes.linkId, links.id), isNull(codes.retiredAt)))
    .where(eq(links.hotelId, hotelId))
    .orderBy(asc(creators.name));
}

// Every code a hotel has given out, including retired ones, since a booking
// can still arrive with an old code.
export async function listCodesForHotel(db: Db, hotelId: string) {
  return db
    .select({ id: codes.id, code: codes.code, retiredAt: codes.retiredAt, creatorName: creators.name })
    .from(codes)
    .innerJoin(links, eq(links.id, codes.linkId))
    .innerJoin(creators, eq(creators.id, links.creatorId))
    .where(eq(codes.hotelId, hotelId))
    .orderBy(asc(codes.code));
}

// Where a creator's link takes the guest. followLink counts the click and
// stores nothing else.
export type LinkTarget = {
  // The hotel's booking page, with the link's current code filled in where
  // the booking page has a place for it.
  bookingLink: string;
  // Whether bookingLink carries the code. Otherwise the guest types it in.
  fillsInCode: boolean;
  code: string | null;
  // Whether the hotel shows the perk page first, and what it shows.
  perkPage: boolean;
  hotelName: string;
  creatorName: string;
  discountPercent: number;
  perk: string | null;
};

// `answerTag` is the short tag in a link the Instagram assistant sent
// (src/server/instagram-bot.ts): the click then also counts for that answer.
export async function followLink(db: Db, slug: string, answerTag?: string | null): Promise<LinkTarget | null> {
  const [target] = await db
    .select({
      linkId: links.id,
      bookingSystem: hotels.bookingSystem,
      bookingPageUrl: hotels.bookingPageUrl,
      code: codes.code,
      perkPage: hotels.perkPage,
      hotelName: hotels.name,
      creatorName: creators.name,
      discountPercent: hotels.discountPercent,
      perk: hotels.perk,
    })
    .from(links)
    .innerJoin(hotels, eq(hotels.id, links.hotelId))
    .innerJoin(creators, eq(creators.id, links.creatorId))
    .leftJoin(codes, and(eq(codes.linkId, links.id), isNull(codes.retiredAt)))
    .where(eq(links.slug, slug));
  if (!target) return null;
  const { linkId, bookingSystem, bookingPageUrl, ...shown } = target;

  await db
    .update(links)
    .set({ clicks: sql`${links.clicks} + 1` })
    .where(eq(links.id, linkId));
  if (answerTag) await countAnswerClick(db, answerTag, slug);

  if (!isBookingSystem(bookingSystem)) return { ...shown, bookingLink: bookingPageUrl, fillsInCode: false };
  const system = bookingSystems[bookingSystem];
  const withCode = system.bookingLink(bookingPageUrl, shown.code);
  return {
    ...shown,
    bookingLink: withCode,
    // The same test for every booking system: the code is filled in when it changes the address.
    fillsInCode: shown.code !== null && withCode !== system.bookingLink(bookingPageUrl, null),
  };
}
