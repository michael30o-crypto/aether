/**
 * FAA Civil Aircraft Registry ingestion.
 *
 * Downloads the public ReleasableAircraft.zip (refreshed daily by the FAA),
 * parses ACFTREF.txt (make/model reference) and MASTER.txt (registrations
 * with owner name + address), and loads them into Postgres.
 *
 * Registrants are not necessarily the beneficial owners.
 *
 * Usage:
 *   npm run ingest:faa               # full load (~300K registrations)
 *   FAA_LIMIT=5000 npm run ingest:faa  # capped load for testing
 *
 * Stop the Next.js dev server first — PGlite is single-process.
 */
import { faaFiles, runImport } from "./registry-source";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "../src/db";

const BATCH = 500;
const LIMIT = process.env.FAA_LIMIT ? Number(process.env.FAA_LIMIT) : Infinity;

function toInt(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n !== 0 ? n : null;
}

function orNull(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}

async function main() {
  if (process.env.FAA_LIMIT && (process.env.DATABASE_URL || !Number.isSafeInteger(LIMIT) || LIMIT <= 0))
    throw new Error("FAA_LIMIT must be a positive integer and is only for local samples.");
  const started = Date.now();
  const [run] = await db.insert(schema.ingestRuns).values({ source: "faa-registry" }).returning();

  try {
    const {
      tables: [{ rows: refRows }, { rows: masterRows }],
      publishedAt,
    } = await faaFiles("ACFTREF.TXT", "MASTER.TXT");
    const codes = new Set(refRows.map((r) => r.CODE));
    if (
      !refRows.length ||
      !masterRows.length ||
      refRows.some((r) => !r.CODE || !r.MFR || !r.MODEL) ||
      masterRows.some((r) => !r["N-NUMBER"] || !codes.has(r["MFR MDL CODE"]))
    )
      throw new Error("FAA archive is empty or unrecognized. Existing data retained.");
    console.log(`ACFTREF: ${refRows.length} aircraft models. Loading...`);
    await db.transaction(async (tx) => {
      await tx.delete(schema.faaAircraftRef);
      for (let i = 0; i < refRows.length; i += BATCH) {
        const chunk = refRows.slice(i, i + BATCH).map((r) => ({
          code: r["CODE"],
          make: r["MFR"] ?? "",
          model: r["MODEL"] ?? "",
          typeAircraft: orNull(r["TYPE-ACFT"]),
          typeEngine: orNull(r["TYPE-ENG"]),
          category: orNull(r["AC-CAT"]),
          numEngines: toInt(r["NO-ENG"]),
          numSeats: toInt(r["NO-SEATS"]),
          weightClass: orNull(r["AC-WEIGHT"]),
          cruisingSpeed: toInt(r["SPEED"]),
        }));
        await tx.insert(schema.faaAircraftRef).values(chunk);
      }

      // ---- MASTER.txt → faa_registrations ----
      const total = Math.min(masterRows.length, LIMIT);
      console.log(`MASTER: ${masterRows.length} registrations (loading ${total}). Loading...`);
      await tx.delete(schema.faaRegistrations);
      let loaded = 0;
      for (let i = 0; i < total; i += BATCH) {
        const chunk = masterRows.slice(i, Math.min(i + BATCH, total)).map((r) => ({
          nNumber: r["N-NUMBER"],
          serialNumber: r["SERIAL NUMBER"] ?? "",
          mfrMdlCode: r["MFR MDL CODE"] ?? "",
          yearMfr: toInt(r["YEAR MFR"]),
          registrantType: orNull(r["TYPE REGISTRANT"]),
          registrantName: orNull(r["NAME"]),
          street: orNull(r["STREET"]),
          street2: orNull(r["STREET2"]),
          city: orNull(r["CITY"]),
          state: orNull(r["STATE"]),
          zipCode: orNull(r["ZIP CODE"]),
          country: orNull(r["COUNTRY"]),
          lastActionDate: orNull(r["LAST ACTION DATE"]),
          certIssueDate: orNull(r["CERT ISSUE DATE"]),
          airworthinessDate: orNull(r["AIR WORTH DATE"]),
          expirationDate: orNull(r["EXPIRATION DATE"]),
          statusCode: orNull(r["STATUS CODE"]),
          modeSCodeHex: orNull(r["MODE S CODE HEX"]),
        }));
        await tx.insert(schema.faaRegistrations).values(chunk);
        loaded += chunk.length;
        if ((i / BATCH) % 50 === 0)
          console.log(`  ${loaded}/${total} (${((loaded / total) * 100).toFixed(0)}%)`);
      }

      await tx
        .update(schema.ingestRuns)
        .set({
          status: "ok",
          rowCount: loaded,
          publishedAt,
          finishedAt: new Date(),
          note: `${refRows.length} models, ${loaded} registrations`,
        })
        .where(eq(schema.ingestRuns.id, run.id));
    });

    const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(schema.faaRegistrations);
    console.log(
      `Done in ${((Date.now() - started) / 1000).toFixed(0)}s. ${count} registrations in database.`,
    );
  } catch (err) {
    await db
      .update(schema.ingestRuns)
      .set({
        status: "failed",
        finishedAt: new Date(),
        note: "FAA import failed. Check the source and database.",
      })
      .where(eq(schema.ingestRuns.id, run.id));
    throw err;
  }
}

void runImport("faa-registry", main);
