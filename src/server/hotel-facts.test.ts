import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { type Db, openEmbeddedDb } from "@/db";
import { hotelFacts } from "@/db/schema";
import { alpinaReading, fakeFactReader } from "@/dev/fake-fact-reader";
import { alpinaHome, alpinaWebsite, pretendWebsites } from "@/dev/pretend-hotel-websites";
import type { FactReading } from "@/lib/hotel-facts";
import { InputError } from "./errors";
import {
  addFact,
  changeFact,
  factRules,
  getFactSheet,
  getFactSheetPage,
  readDueFactSheets,
  readFactsNow,
  removeFact,
  setPlace,
  startReadingFacts,
} from "./hotel-facts";
import { createHotel, type Hotel, setWebsite } from "./hotels";

let db: Db;
let alpina: Hotel;

async function addHotel(name: string, website: string | null) {
  const hotel = await createHotel(db, {
    name,
    bookingSystem: "other",
    bookingPageUrl: "https://example.com/book",
    discountPercent: 10,
    commissionBps: 1000,
  });
  await setWebsite(db, hotel.id, website);
  return hotel;
}

beforeEach(async () => {
  db = await openEmbeddedDb("memory://");
  alpina = await addHotel("Hotel Alpina", "hotel-alpina.ch");
});

const web = () => pretendWebsites(alpinaWebsite());
const at = (time: string) => () => new Date(time);

describe("reading the website", () => {
  it("stores what the AI read, each fact with the page it came from", async () => {
    const ai = fakeFactReader();

    expect(await getFactSheet(db, alpina.id)).toBeNull();
    const result = await readFactsNow(db, alpina.id, ai.reader, { fetch: web().fetch, now: at("2026-11-30T10:00:00Z") });

    expect(result).toEqual({ read: true, facts: alpinaReading.facts.length });
    expect(ai.state.read[0].hotelName).toBe("Hotel Alpina");
    expect(ai.state.read[0].pages.map((page) => page.url)).toEqual([
      alpinaHome,
      `${alpinaHome}lage-anreise`,
      `${alpinaHome}zimmer`,
      `${alpinaHome}faq`,
      `${alpinaHome}kulinarik`,
      `${alpinaHome}hunde`,
    ]);

    const sheet = await getFactSheet(db, alpina.id);
    expect(sheet).toMatchObject({
      hotelId: alpina.id,
      town: "Zermatt",
      country: "Switzerland",
      readAt: new Date("2026-11-30T10:00:00Z"),
    });
    // By topic, in the contract's order, and in the AI's order within one.
    expect(sheet?.facts.map((fact) => fact.topic)).toEqual([
      "location",
      "getting_there",
      "getting_there",
      "rooms",
      "breakfast",
      "breakfast",
      "pets",
      "check_in_out",
      "prices",
    ]);
    expect(sheet?.facts).toContainEqual({
      topic: "pets",
      text: "Dogs are welcome for CHF 20 a night.",
      sourceUrl: `${alpinaHome}hunde`,
      fixedByHotel: false,
    });
    expect(sheet?.facts.find((fact) => fact.topic === "prices")?.sourceUrl).toBe(`${alpinaHome}zimmer`);
    expect(await getFactSheetPage(db, alpina.id)).toMatchObject({ website: "https://hotel-alpina.ch/", problem: null, reading: false });
  });

  it("leaves out facts without a page it read, with another topic, empty, or said twice", async () => {
    const reading: FactReading = {
      town: " Zermatt ",
      country: null,
      facts: [
        { topic: "pets", text: "Dogs are welcome.", page: 6 },
        { topic: "pets", text: "Dogs  are welcome. ", page: 1 },
        { topic: "rooms", text: "Rooms with a view.", page: 9 },
        { topic: "rooms", text: "Rooms with a view.", page: 0 },
        { topic: "spa", text: "A sauna.", page: 1 },
        { topic: "other", text: "  ", page: 1 },
      ],
    };

    await readFactsNow(db, alpina.id, fakeFactReader(reading).reader, { fetch: web().fetch });

    const sheet = await getFactSheet(db, alpina.id);
    expect(sheet?.facts).toEqual([{ topic: "pets", text: "Dogs are welcome.", sourceUrl: `${alpinaHome}hunde`, fixedByHotel: false }]);
    expect(sheet).toMatchObject({ town: "Zermatt", country: null });
  });

  it("keeps the facts it has when a read doesn't work, and says why", async () => {
    const ai = fakeFactReader();
    await readFactsNow(db, alpina.id, ai.reader, { fetch: web().fetch, now: at("2026-11-01T10:00:00Z") });

    ai.state.down = true;
    const down = await readFactsNow(db, alpina.id, ai.reader, { fetch: web().fetch, now: at("2026-11-30T10:00:00Z") });
    expect(down).toEqual({ read: false, problem: "The AI answered with error 529. Try again later." });

    const offline = await readFactsNow(db, alpina.id, ai.reader, { fetch: pretendWebsites({}).fetch });
    expect(offline).toEqual({ read: false, problem: "Couldn't open https://hotel-alpina.ch/." });

    const page = await getFactSheetPage(db, alpina.id);
    expect(page).toMatchObject({ problem: "Couldn't open https://hotel-alpina.ch/.", readAt: new Date("2026-11-01T10:00:00Z"), reading: false });
    expect(page.facts).toHaveLength(alpinaReading.facts.length);
  });

  it("doesn't read a website twice at the same time, nor one the hotel doesn't have", async () => {
    const ai = fakeFactReader();
    const first = await startReadingFacts(db, alpina.id, ai.reader, { fetch: web().fetch });
    expect(first).not.toBeNull();
    expect((await getFactSheetPage(db, alpina.id)).reading).toBe(true);
    expect(await startReadingFacts(db, alpina.id, ai.reader, { fetch: web().fetch })).toBeNull();

    // A read that stopped halfway, like when the server restarted, is over after 10 minutes.
    const later = new Date(Date.now() + (factRules.readingMinutes + 1) * 60 * 1000);
    expect((await getFactSheetPage(db, alpina.id, later)).reading).toBe(false);
    expect(await startReadingFacts(db, alpina.id, ai.reader, { fetch: web().fetch, now: () => later })).not.toBeNull();

    const noWebsite = await addHotel("Seaside Cottage", null);
    expect(await startReadingFacts(db, noWebsite.id, ai.reader)).toBeNull();
    expect(ai.state.read).toEqual([]);
  });
});

describe("the hotel's fixes", () => {
  it("survive a re-read: changed, added and removed facts, and the town", async () => {
    const ai = fakeFactReader();
    await readFactsNow(db, alpina.id, ai.reader, { fetch: web().fetch });
    const facts = (await getFactSheetPage(db, alpina.id)).facts;
    const pets = facts.find((fact) => fact.topic === "pets")!;
    const prices = facts.find((fact) => fact.topic === "prices")!;

    await changeFact(db, alpina.id, pets.id, "Dogs are welcome for CHF 25 a night, cats too.");
    await removeFact(db, alpina.id, prices.id);
    await addFact(db, alpina.id, { topic: "parking", text: "Parking in Täsch costs CHF 16 a day." });
    await setPlace(db, alpina.id, { town: "Zermatt (Valais)", country: "Switzerland" });

    // The AI reads the website again and writes the same facts.
    await readFactsNow(db, alpina.id, ai.reader, { fetch: web().fetch });

    const sheet = await getFactSheet(db, alpina.id);
    expect(sheet?.town).toBe("Zermatt (Valais)");
    expect(sheet?.facts.filter((fact) => fact.topic === "pets")).toEqual([
      { topic: "pets", text: "Dogs are welcome for CHF 25 a night, cats too.", sourceUrl: null, fixedByHotel: true },
    ]);
    expect(sheet?.facts.filter((fact) => fact.topic === "prices")).toEqual([]);
    expect(sheet?.facts.filter((fact) => fact.topic === "parking")).toEqual([
      { topic: "parking", text: "Parking in Täsch costs CHF 16 a day.", sourceUrl: null, fixedByHotel: true },
    ]);
    // Everything else is the AI's, as new.
    expect(sheet?.facts).toHaveLength(alpinaReading.facts.length);

    // The AI was told what the hotel wrote and removed.
    const second = ai.state.read[1];
    expect(second.hotelFacts).toEqual(
      expect.arrayContaining([
        { topic: "pets", text: "Dogs are welcome for CHF 25 a night, cats too." },
        { topic: "parking", text: "Parking in Täsch costs CHF 16 a day." },
      ]),
    );
    expect(second.removedFacts).toEqual([{ topic: "prices", text: prices.text }]);
  });

  it("show on the hotel's page as changed or added by the hotel", async () => {
    await readFactsNow(db, alpina.id, fakeFactReader().reader, { fetch: web().fetch });
    const pets = (await getFactSheetPage(db, alpina.id)).facts.find((fact) => fact.topic === "pets")!;
    await changeFact(db, alpina.id, pets.id, "Dogs are welcome.");
    await addFact(db, alpina.id, { topic: "other", text: "Bikes to borrow." });

    const facts = (await getFactSheetPage(db, alpina.id)).facts;
    expect(facts.find((fact) => fact.id === pets.id)).toMatchObject({ fixedByHotel: true, changed: true });
    expect(facts.find((fact) => fact.text === "Bikes to borrow.")).toMatchObject({ fixedByHotel: true, changed: false });

    // Removing a fact the hotel added deletes it for good.
    const bikes = facts.find((fact) => fact.text === "Bikes to borrow.")!;
    await removeFact(db, alpina.id, bikes.id);
    expect(await db.select().from(hotelFacts).where(eq(hotelFacts.id, bikes.id))).toEqual([]);
  });

  it("make a sheet even without a read", async () => {
    await setPlace(db, alpina.id, { town: "Zermatt", country: "Switzerland" });
    expect(await getFactSheet(db, alpina.id)).toEqual({ hotelId: alpina.id, town: "Zermatt", country: "Switzerland", facts: [], readAt: null });
  });

  it("act only on the hotel's own facts, and say what's wrong", async () => {
    await readFactsNow(db, alpina.id, fakeFactReader().reader, { fetch: web().fetch });
    const seaside = await addHotel("Seaside Cottage", "seaside.example");
    const pets = (await getFactSheetPage(db, alpina.id)).facts.find((fact) => fact.topic === "pets")!;

    await expect(changeFact(db, seaside.id, pets.id, "No dogs.")).rejects.toThrow("isn't on the fact sheet");
    await expect(removeFact(db, seaside.id, pets.id)).rejects.toThrow(InputError);
    await expect(changeFact(db, alpina.id, "not-an-id", "No dogs.")).rejects.toThrow(InputError);
    await expect(addFact(db, alpina.id, { topic: "spa", text: "A sauna." })).rejects.toThrow("Pick what the fact is about.");
    await expect(addFact(db, alpina.id, { topic: "other", text: "   " })).rejects.toThrow("Write the fact");
    await expect(addFact(db, alpina.id, { topic: "other", text: "x".repeat(301) })).rejects.toThrow("Keep the fact short");
    await expect(setPlace(db, alpina.id, { town: "x".repeat(81), country: "" })).rejects.toThrow(InputError);

    expect((await getFactSheet(db, alpina.id))?.facts.find((fact) => fact.topic === "pets")?.text).toBe("Dogs are welcome for CHF 20 a night.");
    expect(await getFactSheet(db, seaside.id)).toBeNull();
  });
});

describe("the daily re-read", () => {
  it("reads websites never read, read over 30 days ago, or whose read failed a week ago", async () => {
    const ai = fakeFactReader();
    const pages = alpinaWebsite();
    const hotels = {
      fresh: alpina,
      old: await addHotel("Old Hotel", "old-hotel.ch"),
      failing: await addHotel("Failing Hotel", "failing-hotel.ch"),
      failedRecently: await addHotel("Failed Recently", "failed-recently.ch"),
      never: await addHotel("Never Read", "never-read.ch"),
      noWebsite: await addHotel("No Website", null),
    };
    for (const name of ["old-hotel.ch", "never-read.ch"]) pages[`https://${name}/`] = String(pages[alpinaHome]);
    const internet = pretendWebsites(pages);
    const options = (time: string) => ({ fetch: internet.fetch, now: at(time) });

    await readFactsNow(db, hotels.fresh.id, ai.reader, options("2026-11-20T03:00:00Z"));
    await readFactsNow(db, hotels.old.id, ai.reader, options("2026-10-20T03:00:00Z"));
    await readFactsNow(db, hotels.failing.id, ai.reader, options("2026-11-20T03:00:00Z"));
    await readFactsNow(db, hotels.failedRecently.id, ai.reader, options("2026-11-27T03:00:00Z"));
    ai.state.read = [];

    const run = await readDueFactSheets(db, ai.reader, options("2026-11-30T03:00:00Z"));

    expect(run.read).toBe(2);
    expect(run.problems).toEqual(["Failing Hotel: Couldn't open https://failing-hotel.ch/."]);
    expect(internet.urls().filter((url) => url.endsWith(".ch/")).slice(-3)).toEqual([
      "https://never-read.ch/",
      "https://old-hotel.ch/",
      "https://failing-hotel.ch/",
    ]);
    expect((await getFactSheet(db, hotels.never.id))?.readAt).toEqual(new Date("2026-11-30T03:00:00Z"));
    expect((await getFactSheet(db, hotels.old.id))?.readAt).toEqual(new Date("2026-11-30T03:00:00Z"));
    expect((await getFactSheet(db, hotels.fresh.id))?.readAt).toEqual(new Date("2026-11-20T03:00:00Z"));

    // Run again the same day: nothing's due.
    expect(await readDueFactSheets(db, ai.reader, options("2026-11-30T04:00:00Z"))).toEqual({ read: 0, problems: [] });
  });

  it("reads a few at most per run, and a broken AI is a problem, not a crash", async () => {
    const ai = fakeFactReader();
    ai.state.down = true;
    await addHotel("Second Hotel", "second-hotel.ch");

    const run = await readDueFactSheets(db, ai.reader, { fetch: pretendWebsites(alpinaWebsite()).fetch, limit: 1 });

    expect(run).toEqual({ read: 0, problems: ["Hotel Alpina: The AI answered with error 529. Try again later."] });
  });
});
