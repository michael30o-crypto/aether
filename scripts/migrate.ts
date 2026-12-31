import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { postgresUrl } from "../src/db/config";

async function main() {
  const pool = new Pool({ connectionString: postgresUrl(), connectionTimeoutMillis: 5000 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
    console.log("Database migrations applied.");
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error("Migration failed. Check DATABASE_URL, permissions and schema history.", error instanceof Error ? error.name : "");
  process.exitCode = 1;
});
