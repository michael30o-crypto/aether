/**
 * FAA deregistered-aircraft ingestion (MODULE 07 — ownership history).
 *
 * DEREG.txt in the same public ReleasableAircraft.zip holds every CANCELLED
 * registration. Matching serial number + model code against the active
 * MASTER file reconstructs the ownership chain of any airframe.
 *
 * Usage: npm run ingest:dereg   (stop the dev server first — PGlite)
 */
import { faaFiles, runImport } from "./registry-source";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";

const BATCH = 500;

type Row = Record<string, string>;

/** FAA files are inconsistent: MASTER uses "SERIAL NUMBER", DEREG may use
 *  "SERIAL-NUMBER". Accept every variant. */
function pick(r: Row, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = r[k];
    if (v && v.length > 0) return v;
  }
  return null;
}

function toInt(v: string | null): number | null {
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1903 && n <= new Date().getUTCFullYear() ? n : null;
}

async function main() {
  const started = Date.now();
  const [run] = await db.insert(schema.ingestRuns).values({ source: "faa-dereg" }).returning();

  try {
    const {
      tables: [{ rows, malformed }],
      publishedAt,
    } = await faaFiles("DEREG.TXT");
    console.log(`DEREG: ${rows.length} cancelled registrations. Loading...`);

    const count = await db.transaction(async (tx) => {
      await tx.delete(schema.faaDereg);
      let loaded = 0;
      for (let i = 0; i < rows.length; i += BATCH) {
        const chunk = rows
          .slice(i, i + BATCH)
          .map((r) => ({
            nNumber: pick(r, "N-NUMBER", "N NUMBER") ?? "",
            serialNumber: pick(r, "SERIAL-NUMBER", "SERIAL NUMBER") ?? "",
            mfrMdlCode: pick(r, "MFR-MDL-CODE", "MFR MDL CODE") ?? "",
            yearMfr: toInt(pick(r, "YEAR-MFR", "YEAR MFR")),
            registrantName: pick(r, "NAME"),
            street: pick(r, "STREET-MAIL", "STREET"),
            city: pick(r, "CITY-MAIL", "CITY"),
            state: pick(r, "STATE-ABBREV-MAIL", "STATE-MAIL", "STATE ABBREV", "STATE"),
            country: pick(r, "COUNTRY-MAIL", "COUNTRY"),
            airworthinessDate: pick(r, "AIR-WORTH-DATE", "AIR WORTH DATE"),
            cancelDate: pick(r, "CANCEL-DATE", "CANCEL DATE"),
            statusCode: pick(r, "STATUS-CODE", "STATUS CODE"),
            modeSCodeHex: pick(r, "MODE-S-CODE-HEX", "MODE S CODE HEX"),
          }))
          .filter((c) => c.nNumber && c.serialNumber);
        if (chunk.length) await tx.insert(schema.faaDereg).values(chunk);
        loaded += chunk.length;
        if ((i / BATCH) % 100 === 0)
          console.log(`  ${loaded}/${rows.length} (${((loaded / rows.length) * 100).toFixed(0)}%)`);
      }

      if (!loaded) throw new Error("No usable cancellation records. Existing data retained.");
      await tx
        .update(schema.ingestRuns)
        .set({
          status: "ok",
          rowCount: loaded,
          publishedAt,
          finishedAt: new Date(),
          note: `${loaded} cancellations, ${rows.length - loaded + malformed} skipped`,
        })
        .where(eq(schema.ingestRuns.id, run.id));
      return loaded;
    });

    console.log(`Done in ${((Date.now() - started) / 1000).toFixed(0)}s. ${count} rows.`);
  } catch (err) {
    await db
      .update(schema.ingestRuns)
      .set({
        status: "failed",
        finishedAt: new Date(),
        note: "FAA cancellation import failed. Check the source and database.",
      })
      .where(eq(schema.ingestRuns.id, run.id));
    throw err;
  }
}

void runImport("faa-dereg", main);
