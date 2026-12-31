import "./registry-source";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "../src/db";
import { countryFromIcao24 } from "../src/lib/icao-country";
import { nationalMark, registries, type RegisterCode } from "../src/lib/registries";
import { registerFiles, type AircraftFields } from "./registry-data";

const missing = /^(?:-|N\/A|S\/N|DESCONOCIDO|NO DISPONIBLE|NO REGISTRA(?:DO)?|SIN (?:INFORMACION|NUMERO|REGISTRAR|SERIE))$/i;
function field(value: string) {
  const text = value.trim();
  return missing.test(text.replace(/\s+/g, " ")) ? "" : text;
}

export function prepareAircraft(code: RegisterCode, rows: AircraftFields[]) {
  const { source, country, mark } = registries[code];
  const aircraft = new Map<string, typeof schema.worldAircraft.$inferInsert | null>();
  const year = new Date().getUTCFullYear();
  for (const row of rows) {
    const registration = nationalMark(row.registration);
    if (!registration || !mark.test(registration)) continue;
    const manufacturer = field(row.manufacturer);
    const model = field(row.model);
    const serialNumber = field(row.serialNumber) || null;
    if (aircraft.has(registration) || !manufacturer || !model || (code === "br" && !serialNumber)) {
      aircraft.set(registration, null);
      continue;
    }
    const built = row.built?.trim();
    const icao24 = row.icao24?.trim().toLowerCase() || null;
    if (icao24 && (!/^[a-f0-9]{6}$/.test(icao24) || countryFromIcao24(icao24) !== country))
      throw new Error(`${source}: unexpected Mode S address. Check source columns.`);

    // Whitelist technical fields. Never spread a source row containing contact or identity fields.
    aircraft.set(registration, {
      source, country, registration, manufacturer, model, serialNumber, icao24,
      typecode: row.typecode?.trim() || null,
      built: built && /^\d{4}$/.test(built) && Number(built) >= 1903 && Number(built) <= year ? built : null,
      ...(code === "br" && {
        maxPassengers: row.maxPassengers, saleDate: row.saleDate,
        saleCurrency: row.saleCurrency, saleCents: row.saleCents,
      }),
    });
  }
  const valid = [...aircraft.values()].filter((row) => row !== null);
  if (!valid.length) throw new Error(`${source}: no usable aircraft. Existing data retained.`);
  const addresses = valid.flatMap((r) => r.icao24 ? [r.icao24] : []);
  if (new Set(addresses).size !== addresses.length)
    throw new Error(`${source}: conflicting Mode S addresses. Existing data retained.`);
  return valid;
}

export async function refreshRegister(code: RegisterCode) {
  const { source, run } = registries[code];
  const log = schema.ingestRuns;
  const w = schema.worldAircraft;
  const [entry] = await db.insert(log).values({ source: run }).returning({ id: log.id });
  try {
    const { rows, publishedAt, excluded } = await registerFiles[code]();
    if (!publishedAt || !Number.isFinite(publishedAt.getTime())) throw new Error(`${source}: publication date missing.`);
    const valid = prepareAircraft(code, rows);
    const note = await db.transaction(async (tx) => {
      const [last] = await tx.select({ date: log.publishedAt }).from(log)
        .where(and(eq(log.source, run), eq(log.status, "ok"), isNotNull(log.publishedAt)))
        .orderBy(desc(log.publishedAt)).limit(1);
      if (last?.date && publishedAt < last.date) throw new Error(`${source}: refusing an older snapshot.`);
      await tx.delete(w).where(eq(w.source, source));
      let conflicts = 0;
      for (let i = 0; i < valid.length; i += 500) {
        const batch = valid.slice(i, i + 500);
        // A licensed provider might already hold an address. Preserve its row and watch by mark instead.
        const addresses = batch.flatMap((r) => r.icao24 ? [r.icao24] : []);
        if (addresses.length) {
          const claimed = await tx.select({ address: w.icao24 }).from(w).where(inArray(w.icao24, addresses));
          const taken = new Set(claimed.map((r) => r.address));
          for (const row of batch) {
            if (row.icao24 && taken.has(row.icao24)) {
              row.icao24 = null;
              conflicts++;
            }
          }
        }
        await tx.insert(w).values(batch);
      }
      const summary = [
        `${valid.length} registrations`,
        ...(code === "br" ? [`${valid.filter((r) => r.saleCents).length} dated transfer amounts`] : []),
        `${excluded} out of scope`,
        `${rows.length - valid.length} incomplete or ambiguous`,
        ...(conflicts ? [`${conflicts} overlapping addresses omitted`] : []),
      ].join(", ");
      await tx.update(log)
        .set({ status: "ok", publishedAt, finishedAt: new Date(), rowCount: valid.length, note: summary })
        .where(eq(log.id, entry.id));
      return summary;
    });
    console.log(`${source} (${publishedAt.toISOString().slice(0, 10)}): ${note}.`);
  } catch (error) {
    await db.update(log).set({ status: "failed", finishedAt: new Date(), note: `${source} import failed.` })
      .where(eq(log.id, entry.id));
    throw error;
  }
}
