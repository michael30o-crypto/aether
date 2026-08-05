import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "./schema";

// PGlite = embedded Postgres, stored in ./pgdata.
// Production swap: replace this file's driver with drizzle-orm/neon-http
// pointed at DATABASE_URL. The schema and all queries stay identical.
//
// Note: PGlite is single-process. Stop the dev server before running
// ingestion scripts (and vice versa).

const globalForDb = globalThis as unknown as {
  pgliteClient?: PGlite;
};

const client =
  globalForDb.pgliteClient ?? new PGlite(process.env.PGLITE_DIR ?? "./pgdata");

if (process.env.NODE_ENV !== "production") {
  globalForDb.pgliteClient = client;
}

export const db = drizzle(client, { schema });
export { schema };
