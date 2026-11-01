import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { creators } from "@/db/schema";
import { InputError, isUuid } from "./errors";
import { encrypt } from "./secrets";

export type Creator = typeof creators.$inferSelect;

export type NewCreator = { name: string; handle: string; email: string | null; payoutDetails?: string | null };

export async function createCreator(db: Db, creator: NewCreator): Promise<Creator> {
  const [row] = await db
    .insert(creators)
    .values({ ...creator, payoutDetails: creator.payoutDetails ? encrypt(creator.payoutDetails) : null })
    .returning();
  return row;
}

// Where the creator's money goes. It's stored encrypted, and only a payout shows it.
export async function setPayoutDetails(db: Db, id: string, payoutDetails: string) {
  if (!isUuid(id)) throw new InputError("That creator doesn't exist.");
  await db.update(creators).set({ payoutDetails: encrypt(payoutDetails) }).where(eq(creators.id, id));
}

export async function getCreator(db: Db, id: string): Promise<Creator | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(creators).where(eq(creators.id, id));
  return row ?? null;
}

export async function listCreators(db: Db) {
  const { payoutDetails, ...columns } = getTableColumns(creators);
  return db
    .select({
      ...columns,
      hasPayoutDetails: sql<boolean>`${payoutDetails} is not null`.mapWith(Boolean),
      // Plain SQL for the same reason as in listHotels.
      hotelCount: sql<number>`(select count(*) from links l where l.creator_id = creators.id)`.mapWith(Number),
    })
    .from(creators)
    .orderBy(asc(creators.name));
}
