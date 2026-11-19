import { beforeEach, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { isUniqueViolation } from "./errors";
import { createCreator, listCreators } from "./creators";
import { createHotel, listHotels } from "./hotels";
import { addCreatorToHotel, followLink, listCodesForHotel, listLinksForHotel, replaceCode } from "./links";

let db: Db;
let hotelId: string;
let creatorId: string;

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  const hotel = await createHotel(db, {
    name: "Hotel Alpina",
    bookingSystem: "vayada",
    bookingPageUrl: "https://alpina.booking.vayada.com",
    discountPercent: 10,
    commissionBps: 1000,
  });
  const creator = await createCreator(db, { name: "Mia", handle: "mia", email: null });
  hotelId = hotel.id;
  creatorId = creator.id;
});

it("sends the guest to the booking page with the creator's code and counts the click", async () => {
  await addCreatorToHotel(db, { hotelId, creatorId, slug: "mia-alpina", code: "MIA10" });

  expect(await followLink(db, "mia-alpina")).toBe("https://alpina.booking.vayada.com/book?promoCode=MIA10");
  await followLink(db, "mia-alpina");

  const [link] = await listLinksForHotel(db, hotelId);
  expect(link).toMatchObject({ creatorName: "Mia", code: "MIA10", clicks: 2, bookingCount: 0 });
  expect(await listHotels(db)).toMatchObject([{ creatorCount: 1, bookingCount: 0 }]);
  expect(await listCreators(db)).toMatchObject([{ hotelCount: 1 }]);
});

it("fills in the code on another booking system's page", async () => {
  const other = await createHotel(db, {
    name: "Hotel Seeblick",
    bookingSystem: "other",
    bookingPageUrl: "https://hotel-seeblick.ch/book?promo={code}",
    discountPercent: 10,
    commissionBps: 1000,
  });
  await addCreatorToHotel(db, { hotelId: other.id, creatorId, slug: "mia-seeblick", code: "MIA10" });

  expect(await followLink(db, "mia-seeblick")).toBe("https://hotel-seeblick.ch/book?promo=MIA10");
});

it("doesn't know links nobody made", async () => {
  expect(await followLink(db, "nobody")).toBeNull();
});

it("keeps the link working when the code is replaced", async () => {
  const link = await addCreatorToHotel(db, { hotelId, creatorId, slug: "mia-alpina", code: "MIA10" });
  await replaceCode(db, { hotelId, linkId: link.id, code: "MIA10B" });

  expect(await followLink(db, "mia-alpina")).toBe("https://alpina.booking.vayada.com/book?promoCode=MIA10B");
  const codes = await listCodesForHotel(db, hotelId);
  expect(codes.map((c) => [c.code, c.retiredAt === null])).toEqual([
    ["MIA10", false],
    ["MIA10B", true],
  ]);
});

it("never gives the same code out twice at a hotel", async () => {
  const link = await addCreatorToHotel(db, { hotelId, creatorId, slug: "mia-alpina", code: "MIA10" });
  const sara = await createCreator(db, { name: "Sara", handle: "sara", email: null });

  await expect(addCreatorToHotel(db, { hotelId, creatorId: sara.id, slug: "sara-alpina", code: "MIA10" })).rejects.toSatisfy(
    isUniqueViolation,
  );
  await expect(replaceCode(db, { hotelId, linkId: link.id, code: "MIA10" })).rejects.toSatisfy(isUniqueViolation);
  // The failed replacement left the old code in place.
  expect(await followLink(db, "mia-alpina")).toBe("https://alpina.booking.vayada.com/book?promoCode=MIA10");
});

it("gives a creator one link per hotel", async () => {
  await addCreatorToHotel(db, { hotelId, creatorId, slug: "mia-alpina", code: "MIA10" });
  await expect(addCreatorToHotel(db, { hotelId, creatorId, slug: "mia-alpina-2", code: "MIA20" })).rejects.toSatisfy(
    isUniqueViolation,
  );
  // Nothing from the failed attempt was kept.
  expect(await listCodesForHotel(db, hotelId)).toHaveLength(1);
});
