import { and, desc, eq, ilike, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, schema } from "@/db";
import { containsText } from "./aircraft-models";
import { dataMode } from "./data-mode";
import { nationalMark, nationalRegisters, regionCountries, registries } from "./registries";

export const BRAZIL_SOURCE = registries.br.source;
export const BRAZIL_URL = registries.br.url;

const w = schema.worldAircraft;
const sources = nationalRegisters.map((r) => r.source);
export const worldKey = sql<string>`coalesce(${w.icao24}, ${w.registration})`;

export function internationalRecords() {
  const mode = dataMode();
  const national = inArray(w.source, sources);
  const authority = alias(w, "authority");
  return and(
    sql`${w.country} is distinct from 'United States'`,
    sql`coalesce(${w.registration}, '') !~* '^N[1-9][0-9A-Z]{0,4}$'`,
    mode === "registry" ? national : undefined,
    mode === "opensky"
      ? or(national, and(eq(w.source, "OpenSky"), or(
          isNull(w.registration),
          notInArray(
            sql`upper(replace(${w.registration}, '-', ''))`,
            db.select({ mark: sql`upper(replace(${authority.registration}, '-', ''))` })
              .from(authority).where(and(inArray(authority.source, sources), isNotNull(authority.registration))),
          ),
        )))
      : undefined,
  );
}

export function registrationFilter(query: string) {
  const canonical = nationalMark(query);
  return or(ilike(w.registration, containsText(query)), canonical ? eq(w.registration, canonical) : undefined);
}

export function countryFilter(value: string, partial = false) {
  const group = regionCountries(value);
  return group.length ? inArray(w.country, group) : ilike(w.country, partial ? containsText(value) : value);
}

export function matchesCountry(value: string, country: string | null) {
  return !!country && (country.toLowerCase() === value.toLowerCase() ||
    regionCountries(value).some((name) => name === country));
}

export async function registryCoverage() {
  const ingest = schema.ingestRuns;
  const runs = dataMode() === "sample" ? [] : await db.selectDistinctOn([ingest.source], {
    source: ingest.source, rows: ingest.rowCount, published: ingest.publishedAt, at: ingest.finishedAt,
  }).from(ingest).where(eq(ingest.status, "ok")).orderBy(ingest.source, desc(ingest.finishedAt));
  const registers = nationalRegisters.flatMap((register) => {
    const snapshot = runs.find((run) => run.source === register.run);
    if (!snapshot?.rows) return [];
    return [{
      ...register, count: snapshot.rows,
      date: snapshot.published?.toISOString().slice(0, 10), imported: snapshot.at,
    }];
  });
  return { runs, registers };
}

export type LoadedRegisters = Awaited<ReturnType<typeof registryCoverage>>["registers"];

export function coverageGroups(registers: LoadedRegisters) {
  return [...new Set(registers.map((r) => r.region))].sort().map((region) => {
    const members = registers.filter((r) => r.region === region);
    const count = members.reduce((sum, r) => sum + r.count, 0);
    const value = members.length === 1 ? members[0].country : region;
    const label = members.length === 1 ? value : `${region} · ${members.length} registers`;
    return { value, label, count, members };
  });
}

export function transferLabel(row: {
  saleCents: number | null;
  saleCurrency: string | null;
  saleDate: string | null;
}) {
  if (!row.saleDate || !row.saleCents || !["BRL", "USD"].includes(row.saleCurrency ?? "")) return null;
  return `Reported transfer · ${row.saleCurrency} ${(row.saleCents / 100).toLocaleString("en-US")} · ${row.saleDate}`;
}
