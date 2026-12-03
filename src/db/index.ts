import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";

export type Db = PgDatabase<PgQueryResultHKT>;

export const migrationsFolder = "drizzle";

// With DATABASE_URL set, Siezto uses that Postgres database, and
// `npm run db:migrate` sets up its tables. Without it, Siezto keeps an
// embedded Postgres (PGlite) in .data/ and sets it up on first use, so it runs
// on a laptop with nothing else installed.
export function getDb(): Promise<Db> {
  const store = globalThis as typeof globalThis & { sieztoDb?: Promise<Db> };
  store.sieztoDb ??= openDb().catch((error: unknown) => {
    store.sieztoDb = undefined;
    throw error;
  });
  return store.sieztoDb;
}

async function openDb(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    return drizzlePostgres({ client: new Pool({ connectionString: process.env.DATABASE_URL }) });
  }
  return openEmbeddedDb(process.env.PGLITE_DIR ?? ".data/pglite");
}

// "memory://" keeps the database in memory, for tests.
export async function openEmbeddedDb(dataDir: string): Promise<Db> {
  // PGlite creates its own folder, but not the folders above it.
  if (!dataDir.includes("://")) mkdirSync(dirname(dataDir), { recursive: true });
  const db = drizzlePglite({ client: new PGlite(dataDir) });
  await migrate(db, { migrationsFolder });
  return db;
}
