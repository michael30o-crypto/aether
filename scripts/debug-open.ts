import { PGlite } from "@electric-sql/pglite";

async function main() {
  try {
    const pg = new PGlite("./pgdata", { debug: 1 });
    await pg.waitReady;
    const r = await pg.query("select count(*) as n from faa_registrations");
    console.log("OK:", r.rows);
    await pg.close();
  } catch (e) {
    console.error("FAILED:", e);
  }
  process.exit(0);
}

main();
