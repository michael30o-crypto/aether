/**
 * FAA Civil Aircraft Registry ingestion.
 *
 * Downloads the public ReleasableAircraft.zip (refreshed daily by the FAA),
 * parses ACFTREF.txt (make/model reference) and MASTER.txt (registrations
 * with owner name + address), and loads them into Postgres.
 *
 * This is the root source of "verified owner" in ALTIMETER.
 *
 * Usage:
 *   npm run ingest:faa               # full load (~300K registrations)
 *   FAA_LIMIT=5000 npm run ingest:faa  # capped load for testing
 *
 * Stop the Next.js dev server first — PGlite is single-process.
 */
import { unzipSync } from "fflate";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "../src/db";

const FAA_URL = "https://registry.faa.gov/database/ReleasableAircraft.zip";
const BATCH = 500;
const LIMIT = process.env.FAA_LIMIT ? Number(process.env.FAA_LIMIT) : Infinity;

type Row = Record<string, string>;

/** Parse an FAA comma-delimited file (no quoting; fields never contain commas). */
function parseFaaFile(text: string): Row[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headers = lines[0].replace(/^\uFEFF/, "").split(",").map((h) => h.trim());
  const rows: Row[] = [];
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(",");
    const row: Row = {};
    for (let j = 0; j < headers.length; j++) {
      if (headers[j]) row[headers[j]] = (parts[j] ?? "").trim();
    }
    rows.push(row);
  }
  return rows;
}

function toInt(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n !== 0 ? n : null;
}

function orNull(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}

async function main() {
  const started = Date.now();
  const [run] = await db
    .insert(schema.ingestRuns)
    .values({ source: "faa-registry" })
    .returning();

  try {
    console.log(`Downloading ${FAA_URL} ...`);
    const res = await fetch(FAA_URL, {
      headers: { "User-Agent": "Mozilla/5.0 (ALTIMETER data ingestion)" },
    });
    if (!res.ok) throw new Error(`FAA download failed: HTTP ${res.status}`);
    const zipBytes = new Uint8Array(await res.arrayBuffer());
    console.log(`Downloaded ${(zipBytes.length / 1e6).toFixed(1)} MB. Unzipping...`);

    const files = unzipSync(zipBytes);
    const find = (name: string) => {
      const key = Object.keys(files).find(
        (k) => k.toLowerCase() === name.toLowerCase(),
      );
      if (!key) throw new Error(`${name} not found in archive. Contents: ${Object.keys(files).join(", ")}`);
      // utf-8 TextDecoder strips the BOM automatically (latin1 would corrupt
      // the first header into "ï»¿N-NUMBER" and silently drop every row).
      return new TextDecoder("utf-8").decode(files[key]);
    };

    // ---- ACFTREF.txt → faa_aircraft_ref ----
    const refRows = parseFaaFile(find("ACFTREF.txt"));
    console.log(`ACFTREF: ${refRows.length} aircraft models. Loading...`);
    await db.delete(schema.faaAircraftRef);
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
      const valid = chunk.filter((c) => c.code);
      if (valid.length)
        await db.insert(schema.faaAircraftRef).values(valid).onConflictDoNothing();
    }

    // ---- MASTER.txt → faa_registrations ----
    const masterRows = parseFaaFile(find("MASTER.txt"));
    const total = Math.min(masterRows.length, LIMIT);
    console.log(`MASTER: ${masterRows.length} registrations (loading ${total}). Loading...`);
    await db.delete(schema.faaRegistrations);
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
      const valid = chunk.filter((c) => c.nNumber);
      if (valid.length)
        await db
          .insert(schema.faaRegistrations)
          .values(valid)
          .onConflictDoNothing();
      loaded += valid.length;
      if ((i / BATCH) % 50 === 0)
        console.log(`  ${loaded}/${total} (${((loaded / total) * 100).toFixed(0)}%)`);
    }

    await db
      .update(schema.ingestRuns)
      .set({
        status: "ok",
        rowCount: loaded,
        finishedAt: new Date(),
        note: `${refRows.length} models, ${loaded} registrations`,
      })
      .where(eq(schema.ingestRuns.id, run.id));

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.faaRegistrations);
    console.log(
      `Done in ${((Date.now() - started) / 1000).toFixed(0)}s. ${count} registrations in database.`,
    );
  } catch (err) {
    await db
      .update(schema.ingestRuns)
      .set({ status: "failed", finishedAt: new Date(), note: String(err) })
      .where(eq(schema.ingestRuns.id, run.id));
    throw err;
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
