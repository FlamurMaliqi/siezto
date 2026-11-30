import { and, asc, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { factSheets, hotelFacts, hotels } from "@/db/schema";
import type { Fetcher } from "@/lib/careful-web";
import {
  type Fact,
  type FactReading,
  FactReadingError,
  type FactSheet,
  type FactTopic,
  factTextLimit,
  factTopics,
  isFactTopic,
  placeLimit,
  readWebsite,
  type WebsiteFactsReader,
  type WebsiteText,
} from "@/lib/hotel-facts";
import { InputError, isUuid } from "./errors";
import { getHotel } from "./hotels";

// A hotel's fact sheet (CRE-22): the AI reads the hotel's own website and
// writes down short facts; the hotel, or the admin, fixes what's wrong. A
// re-read replaces the AI's facts, but never one fixed by hand: added,
// changed or removed. Those count as fixedByHotel, whoever fixed them.

export const factRules = {
  // The website is read again after this long.
  readAgainDays: 30,
  // A read that didn't work is tried again after this long.
  tryAgainDays: 7,
  // A read going on longer than this has stopped.
  readingMinutes: 10,
  // Websites the daily job reads at most per run, one after another.
  perDay: 50,
  // What's kept of the AI's answer.
  facts: 60,
};

const day = 24 * 60 * 60 * 1000;

// The hotel's fact sheet, or null if nothing was read or typed yet.
export async function getFactSheet(db: Db, hotelId: string): Promise<FactSheet | null> {
  if (!isUuid(hotelId)) return null;
  const [sheet] = await db.select().from(factSheets).where(eq(factSheets.hotelId, hotelId));
  const facts = await listFacts(db, hotelId);
  if (!sheet?.readAt && !sheet?.placeFixedByHotel && facts.length === 0) return null;
  return {
    hotelId,
    town: sheet?.town ?? null,
    country: sheet?.country ?? null,
    facts: facts.map(({ topic, text, sourceUrl, fixedByHotel }) => ({ topic, text, sourceUrl, fixedByHotel })),
    readAt: sheet?.readAt ?? null,
  };
}

export type ListedFact = Fact & { id: string; changed: boolean };

// The facts the bot sees, by topic, in the order the AI wrote them.
async function listFacts(db: Db, hotelId: string): Promise<ListedFact[]> {
  const rows = await db
    .select()
    .from(hotelFacts)
    .where(and(eq(hotelFacts.hotelId, hotelId), eq(hotelFacts.removed, false)))
    .orderBy(asc(hotelFacts.position), asc(hotelFacts.createdAt));
  return rows
    .map((row) => ({
      id: row.id,
      topic: row.topic,
      text: row.text,
      sourceUrl: row.sourceUrl,
      fixedByHotel: row.fixedByHotel,
      // The hotel changed one of the AI's facts.
      changed: row.aiText !== null,
    }))
    .sort((a, b) => factTopics.indexOf(a.topic) - factTopics.indexOf(b.topic));
}

// The sheet as the hotel's and the admin's pages show it.
export async function getFactSheetPage(db: Db, hotelId: string, now = new Date()) {
  const [sheet] = isUuid(hotelId) ? await db.select().from(factSheets).where(eq(factSheets.hotelId, hotelId)) : [];
  return {
    town: sheet?.town ?? null,
    country: sheet?.country ?? null,
    placeFixedByHotel: sheet?.placeFixedByHotel ?? false,
    website: sheet?.website ?? null,
    readAt: sheet?.readAt ?? null,
    triedAt: sheet?.triedAt ?? null,
    problem: sheet?.problem ?? null,
    reading: sheet?.readingSince != null && isReading(sheet.readingSince, now),
    facts: isUuid(hotelId) ? await listFacts(db, hotelId) : [],
  };
}

function isReading(since: Date, now: Date): boolean {
  return now.getTime() - since.getTime() < factRules.readingMinutes * 60 * 1000;
}

// --- What the hotel or the admin fixes --------------------------------------

export async function addFact(db: Db, hotelId: string, input: { topic: string; text: string }) {
  if (!isFactTopic(input.topic)) throw new InputError("Pick what the fact is about.");
  const text = factText(input.text);
  await db.insert(hotelFacts).values({ hotelId, topic: input.topic, text, sourceUrl: null, fixedByHotel: true, position: 1000 });
}

// Words typed by hand replace the fact. The AI's words are kept, so a
// re-read leaves the same fact out.
export async function changeFact(db: Db, hotelId: string, factId: string, newText: string) {
  const text = factText(newText);
  const fact = await findFact(db, hotelId, factId);
  if (fact.text === text) return;
  await db
    .update(hotelFacts)
    .set({ text, sourceUrl: null, fixedByHotel: true, aiText: fact.fixedByHotel ? fact.aiText : fact.text })
    .where(eq(hotelFacts.id, fact.id));
}

// A fact typed by hand goes. One of the AI's stays hidden, so a re-read
// doesn't bring it back.
export async function removeFact(db: Db, hotelId: string, factId: string) {
  const fact = await findFact(db, hotelId, factId);
  const fromTheAi = !fact.fixedByHotel || fact.aiText !== null;
  if (!fromTheAi) {
    await db.delete(hotelFacts).where(eq(hotelFacts.id, fact.id));
    return;
  }
  await db
    .update(hotelFacts)
    .set({ removed: true, fixedByHotel: true, aiText: fact.aiText ?? fact.text })
    .where(eq(hotelFacts.id, fact.id));
}

// The town and country, typed by hand. Both empty lets the AI's read decide again.
export async function setPlace(db: Db, hotelId: string, input: { town: string; country: string }) {
  const town = input.town.trim().replace(/\s+/g, " ");
  const country = input.country.trim().replace(/\s+/g, " ");
  if (town.length > placeLimit || country.length > placeLimit) throw new InputError("Keep the town and the country short, like Lisbon and Portugal.");
  const values = { town: town || null, country: country || null, placeFixedByHotel: town !== "" || country !== "" };
  await db.insert(factSheets).values({ hotelId, ...values }).onConflictDoUpdate({ target: factSheets.hotelId, set: values });
}

async function findFact(db: Db, hotelId: string, factId: string) {
  const [fact] = isUuid(factId)
    ? await db
        .select()
        .from(hotelFacts)
        .where(and(eq(hotelFacts.id, factId), eq(hotelFacts.hotelId, hotelId), eq(hotelFacts.removed, false)))
    : [];
  if (!fact) throw new InputError("That fact isn't on the fact sheet any more.");
  return fact;
}

function factText(input: string): string {
  const text = input.trim().replace(/\s+/g, " ");
  if (text === "") throw new InputError("Write the fact, like “Dogs are welcome for €10 a night.”");
  if (text.length > factTextLimit) throw new InputError(`Keep the fact short: ${factTextLimit} characters at most.`);
  return text;
}

// --- Reading the website ---------------------------------------------------

export type FactReadResult = { read: true; facts: number } | { read: false; problem: string };

type ReadOptions = { fetch?: Fetcher; now?: () => Date };

// Starts reading the hotel's website: marks the sheet as being read and gives
// back the read itself, to run after the response. Null when the hotel has no
// website, or it's being read already.
export async function startReadingFacts(
  db: Db,
  hotelId: string,
  reader: WebsiteFactsReader,
  options: ReadOptions = {},
): Promise<(() => Promise<FactReadResult>) | null> {
  const hotel = await getHotel(db, hotelId);
  if (!hotel?.website) return null;
  const now = options.now ?? (() => new Date());
  const started = now();
  await db.insert(factSheets).values({ hotelId: hotel.id }).onConflictDoNothing();
  const stopped = new Date(started.getTime() - factRules.readingMinutes * 60 * 1000);
  const claimed = await db
    .update(factSheets)
    .set({ readingSince: started })
    .where(and(eq(factSheets.hotelId, hotel.id), or(isNull(factSheets.readingSince), lt(factSheets.readingSince, stopped))))
    .returning({ hotelId: factSheets.hotelId });
  if (claimed.length === 0) return null;
  const website = hotel.website;
  return () => readFacts(db, { id: hotel.id, name: hotel.name, website }, reader, { ...options, now });
}

// Reads the website now, unless it's being read already.
export async function readFactsNow(db: Db, hotelId: string, reader: WebsiteFactsReader, options: ReadOptions = {}): Promise<FactReadResult> {
  const read = await startReadingFacts(db, hotelId, reader, options);
  return read ? read() : { read: false, problem: "The website is being read already, or the hotel has no website." };
}

async function readFacts(
  db: Db,
  hotel: { id: string; name: string; website: string },
  reader: WebsiteFactsReader,
  options: ReadOptions & { now: () => Date },
): Promise<FactReadResult> {
  const failed = async (problem: string): Promise<FactReadResult> => {
    await db.update(factSheets).set({ triedAt: options.now(), problem, readingSince: null }).where(eq(factSheets.hotelId, hotel.id));
    return { read: false, problem };
  };
  try {
    const website = await readWebsite(hotel.website, { fetch: options.fetch });
    if (website.problem) return await failed(website.problem);
    const kept = await db
      .select()
      .from(hotelFacts)
      .where(and(eq(hotelFacts.hotelId, hotel.id), eq(hotelFacts.fixedByHotel, true)));
    const reading = await reader.read({
      hotelName: hotel.name,
      pages: website.pages,
      hotelFacts: kept.filter((fact) => !fact.removed).map(({ topic, text }) => ({ topic, text })),
      removedFacts: kept.filter((fact) => fact.removed).map(({ topic, text }) => ({ topic, text })),
    });
    const facts = factsFrom(reading, website, kept);
    await db.transaction(async (tx) => {
      await tx.delete(hotelFacts).where(and(eq(hotelFacts.hotelId, hotel.id), eq(hotelFacts.fixedByHotel, false)));
      if (facts.length > 0) {
        await tx.insert(hotelFacts).values(facts.map((fact, position) => ({ ...fact, hotelId: hotel.id, position })));
      }
      const [sheet] = await tx.select().from(factSheets).where(eq(factSheets.hotelId, hotel.id));
      const time = options.now();
      await tx
        .update(factSheets)
        .set({
          ...(sheet?.placeFixedByHotel ? {} : { town: place(reading.town), country: place(reading.country) }),
          website: website.website,
          readAt: time,
          triedAt: time,
          problem: null,
          readingSince: null,
        })
        .where(eq(factSheets.hotelId, hotel.id));
    });
    return { read: true, facts: facts.length };
  } catch (error) {
    if (error instanceof FactReadingError) return failed(error.message);
    await failed("Something went wrong while reading the website. Try again later.");
    throw error;
  }
}

// The AI's facts as they're kept: each with the address of its page, said
// once, short, and without the ones the hotel wrote, changed or removed.
function factsFrom(
  reading: FactReading,
  website: WebsiteText,
  kept: { topic: FactTopic; text: string; aiText: string | null }[],
): { topic: FactTopic; text: string; sourceUrl: string }[] {
  const key = (topic: string, text: string) => `${topic} ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()}`;
  const seen = new Set(kept.flatMap((fact) => [key(fact.topic, fact.text), ...(fact.aiText ? [key(fact.topic, fact.aiText)] : [])]));
  const facts: { topic: FactTopic; text: string; sourceUrl: string }[] = [];
  for (const fact of reading.facts) {
    const page = website.pages[fact.page - 1];
    const text = fact.text.trim().replace(/\s+/g, " ");
    // A fact without a page the AI read, or an empty or long one, isn't kept.
    if (!page || !isFactTopic(fact.topic) || text === "" || text.length > factTextLimit * 2) continue;
    if (seen.has(key(fact.topic, text))) continue;
    seen.add(key(fact.topic, text));
    facts.push({ topic: fact.topic, text, sourceUrl: page.url });
    if (facts.length >= factRules.facts) break;
  }
  return facts;
}

function place(value: string | null): string | null {
  const text = value?.trim().replace(/\s+/g, " ") ?? "";
  return text && text.length <= placeLimit ? text : null;
}

// --- The daily re-read -----------------------------------------------------

// Reads the websites that are due: never read, read more than 30 days ago,
// or the last try didn't work and was more than 7 days ago. One after
// another; a website that can't be read is a problem in the list, not an
// error.
export async function readDueFactSheets(
  db: Db,
  reader: WebsiteFactsReader,
  options: ReadOptions & { limit?: number } = {},
): Promise<{ read: number; problems: string[] }> {
  const now = options.now ?? (() => new Date());
  const started = now();
  const readBefore = new Date(started.getTime() - factRules.readAgainDays * day);
  const triedBefore = new Date(started.getTime() - factRules.tryAgainDays * day);
  const due = await db
    .select({ id: hotels.id, name: hotels.name })
    .from(hotels)
    .leftJoin(factSheets, eq(factSheets.hotelId, hotels.id))
    .where(
      and(
        isNotNull(hotels.website),
        or(
          isNull(factSheets.triedAt),
          lt(factSheets.triedAt, readBefore),
          and(isNotNull(factSheets.problem), lt(factSheets.triedAt, triedBefore)),
        ),
      ),
    )
    .orderBy(sql`${factSheets.triedAt} asc nulls first`, asc(hotels.name))
    .limit(options.limit ?? factRules.perDay);

  let read = 0;
  const problems: string[] = [];
  for (const hotel of due) {
    try {
      const start = await startReadingFacts(db, hotel.id, reader, { ...options, now });
      if (!start) continue;
      const result = await start();
      if (result.read) read++;
      else problems.push(`${hotel.name}: ${result.problem}`);
    } catch (error) {
      problems.push(`${hotel.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { read, problems };
}
