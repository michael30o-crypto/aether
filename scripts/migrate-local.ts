import "./local-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { localDataDir } from "../src/db/config";

async function main() {
  const dir = path.resolve(localDataDir());
  if (path.dirname(dir) !== process.cwd() || !/^pgdata-registry[\w-]*$/.test(path.basename(dir))) {
    throw new Error("Choose a dedicated, versioned pgdata-registry or pgdata-sample directory.");
  }
  if (existsSync(path.join(dir, "postmaster.pid"))) {
    throw new Error(
      "The local database has a process marker. Stop the server and verify it is offline first.",
    );
  }
  const existing = existsSync(path.join(dir, "PG_VERSION"));
  const pg = await PGlite.create(dir);
  try {
    if (existing) {
      const { rows } = await pg.query<{ versioned: boolean }>(
        "select to_regclass('drizzle.__drizzle_migrations') is not null as versioned",
      );
      if (!rows[0].versioned) throw new Error("Refusing to migrate an unversioned database.");
    }
    await migrate(drizzle(pg), { migrationsFolder: "./drizzle" });
    console.log(`Local migrations applied to ${path.basename(dir)}.`);
  } finally {
    await pg.close();
  }
}

void main();
