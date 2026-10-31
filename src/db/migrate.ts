import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { migrationsFolder } from "./index";

// Sets up or updates the tables in the database at DATABASE_URL. The embedded
// laptop database sets itself up, so it doesn't need this.
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL to the Postgres database to update.");
  process.exit(1);
}

const pool = new Pool({ connectionString: url });
await migrate(drizzle({ client: pool }), { migrationsFolder });
await pool.end();
console.log("The database is up to date.");
