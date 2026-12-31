import { download, parseCsv, runImport } from "./registry-source";
import { eq } from "drizzle-orm";
import { db, schema } from "../src/db";

const URL = "https://davidmegginson.github.io/ourairports-data/airports.csv";

async function main() {
  const [run] = await db.insert(schema.ingestRuns).values({ source: "ourairports" }).returning();
  try {
    const { res, publishedAt } = await download(URL);
    const [headers, ...rows] = parseCsv(await res.text());
    const cols = ["type", "icao_code", "iata_code", "latitude_deg", "longitude_deg"].map((name) =>
      headers.indexOf(name),
    );
    if (cols.some((i) => i < 0)) throw new Error("Unexpected OurAirports CSV columns.");
    const [type, code, iata, lat, lon] = cols;
    const airports: (typeof schema.airports.$inferInsert)[] = [];
    for (const row of rows) {
      if (!["large_airport", "medium_airport", "small_airport"].includes(row[type])) continue;
      const icao = row[code];
      if (!/^[A-Z]{4}$/.test(icao)) continue;
      const latitude = Number(row[lat]);
      const longitude = Number(row[lon]);
      if (!row[lat] || !row[lon] || !(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180))
        throw new Error(`Invalid coordinates for ${icao}.`);
      airports.push({ icao, iata: /^[A-Z]{3}$/.test(row[iata]) ? row[iata] : null, latitude, longitude });
    }
    if (!airports.length) throw new Error("No airports with ICAO codes. Existing data retained.");
    await db.transaction(async (tx) => {
      await tx.delete(schema.airports);
      for (let i = 0; i < airports.length; i += 500) {
        await tx.insert(schema.airports).values(airports.slice(i, i + 500));
      }
      await tx
        .update(schema.ingestRuns)
        .set({ status: "ok", rowCount: airports.length, publishedAt, finishedAt: new Date() })
        .where(eq(schema.ingestRuns.id, run.id));
    });
    console.log(`Imported ${airports.length} airport coordinates from OurAirports.`);
  } catch (error) {
    await db
      .update(schema.ingestRuns)
      .set({ status: "failed", finishedAt: new Date(), note: "Airport import failed." })
      .where(eq(schema.ingestRuns.id, run.id));
    throw error;
  }
}

void runImport("ourairports", main);
