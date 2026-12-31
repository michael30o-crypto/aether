import { existsSync } from "node:fs";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { localDataDir } from "../src/db/config";
import { dataMode } from "../src/lib/data-mode";

// Run before importing the database module: constructing PGlite opens the directory.
if (dataMode() === "sample" || (!process.env.DATABASE_URL && /pgdata-sample/i.test(localDataDir()))) {
  throw new Error("Real imports require a separate registry database.");
}
if (!process.env.DATABASE_URL && existsSync(join(localDataDir(), "postmaster.pid"))) {
  throw new Error("The local store has a process marker. Verify the server is stopped before importing.");
}

const FAA_URL = "https://registry.faa.gov/database/ReleasableAircraft.zip";

/** Quoted CSV fields can include commas, doubled quotes and embedded newlines. */
export function parseCsv(text: string, delimiter = ","): string[][] {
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
    } else if (c === delimiter) {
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
  if (inQuotes) throw new Error("The CSV ends inside a quoted field.");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  return rows;
}

export async function download(url: string) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(120_000),
    headers: { "User-Agent": "Mozilla/5.0 (ALTIMETER data ingestion)" },
  });
  if (!res.ok) throw new Error(`Source download failed: HTTP ${res.status}`);
  const modified = res.headers.get("last-modified");
  return { res, publishedAt: modified ? new Date(modified) : null };
}

export async function faaFiles(...names: string[]) {
  const { res, publishedAt } = await download(FAA_URL);
  const archive = unzipSync(new Uint8Array(await res.arrayBuffer()), {
    filter: (file) => names.includes(file.name.toUpperCase()),
  });
  const tables = names.map((name) => {
    const key = Object.keys(archive).find((k) => k.toUpperCase() === name);
    if (!key) throw new Error(`${name} missing from FAA archive.`);
    const lines = new TextDecoder().decode(archive[key]).trimEnd().split(/\r?\n/);
    const headers = lines
      .shift()!
      .split(",")
      .map((h) => h.trim());
    const rows: Record<string, string>[] = [];
    let malformed = 0;
    for (const line of lines) {
      const parts = line.split(",");
      if (parts.length !== headers.length) {
        malformed++;
        continue;
      }
      const row: Record<string, string> = {};
      headers.forEach((h, i) => {
        if (h) row[h] = parts[i].trim();
      });
      rows.push(row);
    }
    if (malformed) {
      if (name !== "DEREG.TXT") throw new Error(`${name}: ${malformed} misaligned rows. Import stopped.`);
      console.warn(`${name}: skipped ${malformed} misaligned cancellation rows.`);
    }
    return { rows, malformed };
  });
  return { tables, publishedAt };
}

export async function runImport(name: string, main: () => Promise<void>) {
  try {
    const { checkRegistryMode } = await import("../src/db");
    await checkRegistryMode();
    await main();
  } catch (error) {
    console.error(
      `[${name}]`,
      error instanceof Error && !error.cause
        ? error.message
        : "Import failed. Check the source and database.",
    );
    process.exitCode = 1;
  } finally {
    await globalThis.aetherLocal?.close();
    await globalThis.aetherPool?.end();
  }
}
