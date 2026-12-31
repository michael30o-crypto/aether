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
import { parseCsv, runImport } from "./registry-source";
import { readFile } from "node:fs/promises";
import { eq, isNotNull } from "drizzle-orm";
import { db, schema } from "../src/db";
import { countryFromIcao24 } from "../src/lib/icao-country";
import { requireOpenSky } from "../src/lib/data-mode";

const URL = "https://opensky-network.org/datasets/metadata/aircraftDatabase.csv";
const BATCH = 500;

const clean = (v: string | undefined): string | null => {
  const t = (v ?? "").trim().replace(/^'+|'+$/g, "");
  return t.length > 0 ? t : null;
};

async function main() {
  requireOpenSky();
  const started = Date.now();
  const [run] = await db.insert(schema.ingestRuns).values({ source: "world-registry" }).returning();

  try {
    let text: string;
    if (process.env.WORLD_CSV) {
      console.log(`Reading local file ${process.env.WORLD_CSV}...`);
      text = await readFile(process.env.WORLD_CSV, "utf8");
    } else {
      console.log(`Downloading ${URL} (~95 MB)...`);
      const res = await fetch(URL, {
        signal: AbortSignal.timeout(120_000),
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
    const iSerial = col("serialnumber");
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

    const count = await db.transaction(async (tx) => {
      await tx.delete(schema.worldAircraft).where(eq(schema.worldAircraft.source, "OpenSky"));
      let loaded = 0;
      const reserved = await tx.select({ address: schema.worldAircraft.icao24 })
        .from(schema.worldAircraft).where(isNotNull(schema.worldAircraft.icao24));
      const seen = new Set(reserved.map((r) => r.address));
      let chunk: (typeof schema.worldAircraft.$inferInsert)[] = [];
      for (let i = 1; i < all.length; i++) {
        const r = all[i];
        const icao = clean(r[iIcao])?.toLowerCase();
        if (!icao || !/^[0-9a-f]{6}$/.test(icao) || seen.has(icao)) continue;
        seen.add(icao);
        chunk.push({
          icao24: icao,
          registration: clean(r[iReg]),
          serialNumber: clean(r[iSerial]),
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
          await tx.insert(schema.worldAircraft).values(chunk);
          loaded += chunk.length;
          chunk = [];
          if (loaded % 50000 === 0) console.log(`  ${loaded} (${((i / all.length) * 100).toFixed(0)}%)`);
        }
      }
      if (chunk.length) {
        await tx.insert(schema.worldAircraft).values(chunk);
        loaded += chunk.length;
      }

      if (!loaded) throw new Error("No usable aircraft records. Existing data retained.");
      await tx
        .update(schema.ingestRuns)
        .set({
          status: "ok",
          rowCount: loaded,
          finishedAt: new Date(),
          note: `${loaded} worldwide aircraft (OpenSky metadata db)`,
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
        note: "Worldwide import failed. Check the source and database.",
      })
      .where(eq(schema.ingestRuns.id, run.id));
    throw err;
  }
}

void runImport("world-registry", main);
