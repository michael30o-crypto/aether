/**
 * FAA deregistered-aircraft ingestion (MODULE 07 — ownership history).
 *
 * DEREG.txt in the same public ReleasableAircraft.zip holds every CANCELLED
 * registration. Matching serial number + model code against the active
 * MASTER file reconstructs the ownership chain of any airframe.
 *
 * Usage: npm run ingest:dereg   (stop the dev server first — PGlite)
 */
import { unzipSync } from "fflate";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";

const FAA_URL = "https://registry.faa.gov/database/ReleasableAircraft.zip";
const BATCH = 500;

type Row = Record<string, string>;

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
  return Number.isFinite(n) && n !== 0 ? n : null;
}

async function main() {
  const started = Date.now();
  const [run] = await db
    .insert(schema.ingestRuns)
    .values({ source: "faa-dereg" })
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
    const key = Object.keys(files).find((k) => k.toLowerCase() === "dereg.txt");
    if (!key)
      throw new Error(`DEREG.txt not found. Contents: ${Object.keys(files).join(", ")}`);
    const text = new TextDecoder("utf-8").decode(files[key]);

    const rows = parseFaaFile(text);
    console.log(`DEREG headers: ${Object.keys(rows[0] ?? {}).join(" | ")}`);
    console.log(`DEREG: ${rows.length} cancelled registrations. Loading...`);

    await db.delete(schema.faaDereg);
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
      if (chunk.length) await db.insert(schema.faaDereg).values(chunk);
      loaded += chunk.length;
      if ((i / BATCH) % 100 === 0)
        console.log(`  ${loaded}/${rows.length} (${((loaded / rows.length) * 100).toFixed(0)}%)`);
    }

    await db
      .update(schema.ingestRuns)
      .set({
        status: "ok",
        rowCount: loaded,
        finishedAt: new Date(),
        note: `${loaded} deregistered records (ownership history)`,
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
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
