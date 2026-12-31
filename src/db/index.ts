import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePglite, type PgliteQueryResultHKT } from "drizzle-orm/pglite";
import { drizzle as drizzlePg, type NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { localDataDir, postgresUrl } from "./config";
import { dataMode } from "../lib/data-mode";
import * as schema from "./schema";

declare global {
  var aetherPool: Pool | undefined;
  var aetherLocal: PGlite | undefined;
}

export type Database = PgDatabase<PgliteQueryResultHKT | NodePgQueryResultHKT, typeof schema>;

function createDb(): Database {
  // Build workers import dynamic route modules. A Pool connects on the first
  // query, whereas constructing PGlite opens the single-writer data directory.
  const building = process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD;
  if (building || process.env.DATABASE_URL || process.env.NODE_ENV === "production") {
    if (!globalThis.aetherPool) {
      const pool = new Pool({
        connectionString: building ? undefined : postgresUrl(),
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
      });
      pool.on("error", (error) => console.error("[database] idle connection error", error.name));
      globalThis.aetherPool = pool;
    }
    return drizzlePg(globalThis.aetherPool, { schema });
  }

  globalThis.aetherLocal ??= new PGlite(localDataDir());
  return drizzlePglite(globalThis.aetherLocal, { schema });
}

export const db = createDb();
export { schema };

export async function checkRegistryMode() {
  const { rows: [state] } = await db.execute<{
    sample: boolean; operational: boolean; faa: boolean; aircraft: boolean;
    fixture_contacts: boolean; fixture_flights: boolean;
  }>(sql`select
    exists(select 1 from ingest_runs where source = 'sample-registry') as sample,
    exists(select 1 from ingest_runs where source <> 'sample-registry' and status = 'ok') as operational,
    exists(select 1 from ingest_runs where source = 'faa-registry' and status = 'ok' and row_count > 0) as faa,
    exists(select 1 from faa_registrations) as aircraft,
    exists(select 1 from contacts where verified_source = 'Sample registry') as fixture_contacts,
    exists(select 1 from flight_activity where source = 'sample') as fixture_flights`);
  const testing = dataMode() === "sample";
  const contaminated = state.sample || state.fixture_contacts || state.fixture_flights;
  if (testing ? !state.sample || state.operational : contaminated)
    throw new Error("Test and operational records must use separate databases.");
  if (!testing && state.aircraft && !state.faa)
    throw new Error("US registration records have no successful FAA import. Verify the selected registry.");
  return { imported: state.faa && state.aircraft };
}
