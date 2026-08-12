/**
 * Worldwide aircraft registry ingestion (OpenSky aircraft metadata database).
 *
 * ~500K aircraft across every country, keyed by Mode S hex (icao24) — the
 * same key the live radar uses. Gives registration, type, operator, owner,
 * and country for aircraft the FAA registry can't see.
 *
 * Usage: npm run ingest:world   (stop the dev server first — PGlite)
 * Optional: set WORLD_CSV=path\to\aircraftDatabase.csv to skip the download
 * (useful when opensky-network.org resets long transfers — download with
 * curl.exe --retry 10 -C - first, then ingest from disk).
 */
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";
import { countryFromIcao24 } from "../src/lib/icao-country";

const URL = "https://opensky-network.org/datasets/metadata/aircraftDatabase.csv";
const BATCH = 500;

/** Streaming-friendly CSV parser that handles quoted fields with commas,
 *  escaped quotes ("") and newlines inside quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  return rows;
}

const clean = (v: string | undefined): string | null => {
  const t = (v ?? "").trim().replace(/^'+|'+$/g, "");
  return t.length > 0 ? t : null;
};

async function main() {
  const started = Date.now();
  const [run] = await db
    .insert(schema.ingestRuns)
    .values({ source: "world-registry" })
    .returning();

  try {
    let text: string;
    if (process.env.WORLD_CSV) {
      console.log(`Reading local file ${process.env.WORLD_CSV}...`);
      text = await readFile(process.env.WORLD_CSV, "utf8");
    } else {
      console.log(`Downloading ${URL} (~95 MB)...`);
      const res = await fetch(URL, {
        headers: { "User-Agent": "Mozilla/5.0 (ALTIMETER data ingestion)" },
      });
      if (!res.ok) throw new Error(`Download failed: HTTP ${res.status}`);
      text = await res.text();
    }
    console.log(`Loaded ${(text.length / 1e6).toFixed(1)} MB. Parsing CSV...`);

    const all = parseCsv(text);
    const headers = all[0].map((h) => h.trim().toLowerCase());
    const col = (name: string) => headers.indexOf(name);
    const iIcao = col("icao24");
    const iReg = col("registration");
    const iMfr = col("manufacturername");
    const iModel = col("model");
    const iType = col("typecode");
    const iOperator = col("operator");
    const iOwner = col("owner");
    const iBuilt = col("built");
    const iCat = col("categorydescription");
    if (iIcao < 0) throw new Error(`icao24 column missing. Headers: ${headers.join(", ")}`);

    console.log(`Headers: ${headers.join(" | ")}`);
    console.log(`${all.length - 1} aircraft. Loading...`);

    await db.delete(schema.worldAircraft);
    let loaded = 0;
    const seen = new Set<string>();
    let chunk: (typeof schema.worldAircraft.$inferInsert)[] = [];
    for (let i = 1; i < all.length; i++) {
      const r = all[i];
      const icao = clean(r[iIcao])?.toLowerCase();
      if (!icao || icao.length !== 6 || seen.has(icao)) continue;
      seen.add(icao);
      chunk.push({
        icao24: icao,
        registration: clean(r[iReg]),
        manufacturer: clean(r[iMfr]),
        model: clean(r[iModel]),
        typecode: clean(r[iType]),
        operator: clean(r[iOperator]),
        owner: clean(r[iOwner]),
        // Country of registry is derived from the ICAO 24-bit address block —
        // authoritative and always present, unlike the CSV metadata.
        country: countryFromIcao24(icao),
        built: clean(r[iBuilt]),
        categoryDescription: clean(r[iCat]),
      });
      if (chunk.length >= BATCH) {
        await db.insert(schema.worldAircraft).values(chunk);
        loaded += chunk.length;
        chunk = [];
        if (loaded % 50000 === 0)
          console.log(`  ${loaded} (${((i / all.length) * 100).toFixed(0)}%)`);
      }
    }
    if (chunk.length) {
      await db.insert(schema.worldAircraft).values(chunk);
      loaded += chunk.length;
    }

    await db
      .update(schema.ingestRuns)
      .set({
        status: "ok",
        rowCount: loaded,
        finishedAt: new Date(),
        note: `${loaded} worldwide aircraft (OpenSky metadata db)`,
      })
      .where(eq(schema.ingestRuns.id, run.id));

    console.log(`Done in ${((Date.now() - started) / 1000).toFixed(0)}s. ${loaded} rows.`);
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
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
