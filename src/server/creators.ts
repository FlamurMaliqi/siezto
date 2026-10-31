import { asc, eq, getTableColumns, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { creators } from "@/db/schema";
import { isUuid } from "./errors";

export type Creator = typeof creators.$inferSelect;

export type NewCreator = { name: string; handle: string; email: string | null };

export async function createCreator(db: Db, creator: NewCreator): Promise<Creator> {
  const [row] = await db.insert(creators).values(creator).returning();
  return row;
}

export async function getCreator(db: Db, id: string): Promise<Creator | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(creators).where(eq(creators.id, id));
  return row ?? null;
}

export async function listCreators(db: Db) {
  return db
    .select({
      ...getTableColumns(creators),
      // Plain SQL for the same reason as in listHotels.
      hotelCount: sql<number>`(select count(*) from links l where l.creator_id = creators.id)`.mapWith(Number),
    })
    .from(creators)
    .orderBy(asc(creators.name));
}
