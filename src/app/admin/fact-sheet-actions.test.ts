import { beforeAll, describe, expect, it } from "vitest";
import { type Db, getDb } from "@/db";
import { alpinaReading, fakeFactReader } from "@/dev/fake-fact-reader";
import { alpinaWebsite, pretendWebsites } from "@/dev/pretend-hotel-websites";
import { addFact, getFactSheet, getFactSheetPage, readFactsNow } from "@/server/hotel-facts";
import { createHotel, type Hotel, setWebsite } from "@/server/hotels";
import { addFactAction, changeFactAction, removeFactAction, setPlaceAction } from "./actions";

// The admin fixes a hotel's fact sheet through the admin's forms, the same
// way the hotel does on its own page, and a re-read keeps the fixes.

let db: Db;
let alpina: Hotel;
let seaside: Hotel;

beforeAll(async () => {
  process.env.PGLITE_DIR = "memory://";
  db = await getDb();
  const hotel = async (name: string, website: string) => {
    const created = await createHotel(db, {
      name,
      bookingSystem: "other",
      bookingPageUrl: "https://example.com/book",
      discountPercent: 10,
      commissionBps: 1000,
    });
    await setWebsite(db, created.id, website);
    return created;
  };
  alpina = await hotel("Hotel Alpina", "hotel-alpina.ch");
  seaside = await hotel("Seaside Cottage", "seaside.example");
});

function fields(values: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

// Where the action sends the admin afterwards: every admin action ends in a redirect.
async function redirectOf(action: Promise<unknown>): Promise<string> {
  try {
    await action;
  } catch (error) {
    const digest = (error as { digest?: unknown }).digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT;")) return digest.split(";")[2];
    throw error;
  }
  throw new Error("The action didn't redirect.");
}

const read = (ai = fakeFactReader()) => readFactsNow(db, alpina.id, ai.reader, { fetch: pretendWebsites(alpinaWebsite()).fetch });
const factAbout = async (hotel: Hotel, topic: string) => (await getFactSheetPage(db, hotel.id)).facts.find((fact) => fact.topic === topic)!;

describe("the admin's fixes to a fact sheet", () => {
  it("change, add and remove facts, and set the town, and survive a re-read", async () => {
    const ai = fakeFactReader();
    await read(ai);
    const back = `/admin/hotels/${alpina.id}`;
    const pets = await factAbout(alpina, "pets");
    const prices = await factAbout(alpina, "prices");

    expect(await redirectOf(changeFactAction(alpina.id, pets.id, fields({ text: "Dogs are welcome for CHF 25 a night." })))).toBe(back);
    expect(await redirectOf(removeFactAction(alpina.id, prices.id))).toBe(back);
    expect(await redirectOf(addFactAction(alpina.id, fields({ topic: "other", text: "Free e-bikes to borrow." })))).toBe(back);
    expect(await redirectOf(setPlaceAction(alpina.id, fields({ town: "Zermatt (Valais)", country: "Switzerland" })))).toBe(back);

    // The AI reads the website again and writes the same facts.
    await read(ai);

    const sheet = await getFactSheet(db, alpina.id);
    expect(sheet?.town).toBe("Zermatt (Valais)");
    expect(sheet?.facts.filter((fact) => fact.topic === "pets")).toEqual([
      { topic: "pets", text: "Dogs are welcome for CHF 25 a night.", sourceUrl: null, fixedByHotel: true },
    ]);
    expect(sheet?.facts.filter((fact) => fact.topic === "prices")).toEqual([]);
    expect(sheet?.facts.filter((fact) => fact.topic === "other")).toEqual([
      { topic: "other", text: "Free e-bikes to borrow.", sourceUrl: null, fixedByHotel: true },
    ]);
    expect(sheet?.facts).toHaveLength(alpinaReading.facts.length);
    // The AI was told about them, like about the hotel's own fixes.
    expect(ai.state.read[1].removedFacts).toEqual([{ topic: "prices", text: prices.text }]);
    expect(ai.state.read[1].hotelFacts).toContainEqual({ topic: "other", text: "Free e-bikes to borrow." });

    // A fact added by hand and then removed goes for good.
    const bikes = (await getFactSheetPage(db, alpina.id)).facts.find((fact) => fact.topic === "other")!;
    await redirectOf(removeFactAction(alpina.id, bikes.id));
    expect((await getFactSheet(db, alpina.id))?.facts.some((fact) => fact.topic === "other")).toBe(false);
  });

  it("act only on that hotel's facts, and say what's wrong", async () => {
    await addFact(db, seaside.id, { topic: "pets", text: "No pets, sorry." });
    const seasidePets = await factAbout(seaside, "pets");
    const back = `/admin/hotels/${alpina.id}`;

    // A fact of another hotel, through this hotel's page.
    expect(await redirectOf(changeFactAction(alpina.id, seasidePets.id, fields({ text: "Dogs welcome." })))).toBe(
      `${back}?error=${encodeURIComponent("That fact isn't on the fact sheet any more.")}`,
    );
    expect(await redirectOf(removeFactAction(alpina.id, seasidePets.id))).toMatch(/\?error=/);
    expect(await redirectOf(changeFactAction(alpina.id, "not-an-id", fields({ text: "Dogs welcome." })))).toMatch(/\?error=/);
    expect((await getFactSheet(db, seaside.id))?.facts).toEqual([
      { topic: "pets", text: "No pets, sorry.", sourceUrl: null, fixedByHotel: true },
    ]);

    // Wrong input.
    const error = async (action: Promise<unknown>) => decodeURIComponent((await redirectOf(action)).split("?error=")[1] ?? "");
    expect(await error(addFactAction(alpina.id, fields({ topic: "spa", text: "A sauna." })))).toBe("Pick what the fact is about.");
    expect(await error(addFactAction(alpina.id, fields({ topic: "other", text: " " })))).toMatch(/^Write the fact/);
    expect(await error(addFactAction(alpina.id, fields({ topic: "other", text: "x".repeat(301) })))).toMatch(/^Keep the fact short/);
    const pets = await factAbout(alpina, "pets");
    expect(await error(changeFactAction(alpina.id, pets.id, fields({ text: "" })))).toMatch(/^Write the fact/);
    expect(await error(setPlaceAction(alpina.id, fields({ town: "x".repeat(81), country: "" })))).toMatch(/^Keep the town/);
    expect((await getFactSheet(db, alpina.id))?.facts.find((fact) => fact.topic === "pets")?.text).toBe(
      "Dogs are welcome for CHF 25 a night.",
    );
  });
});
