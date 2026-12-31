import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

type Airport = typeof schema.airports.$inferSelect;

export function greatCircleNm(from: Airport, to: Airport) {
  const rad = Math.PI / 180;
  const latitude = Math.sin(((to.latitude - from.latitude) * rad) / 2);
  const longitude = Math.sin(((to.longitude - from.longitude) * rad) / 2);
  const h = latitude ** 2 + Math.cos(from.latitude * rad) * Math.cos(to.latitude * rad) * longitude ** 2;
  return Math.ceil(2 * (6371.0088 / 1.852) * Math.asin(Math.sqrt(Math.min(1, h))));
}

async function lookup(code: string) {
  const a = schema.airports;
  return db
    .select()
    .from(a)
    .where(eq(code.length === 4 ? a.icao : a.iata, code))
    .limit(2);
}

type Route = { origin: string | null; destination: string | null; routeNm: number | null };

export async function resolveRoute(origin: string, destination: string): Promise<Route | { error: string }> {
  if (!origin && !destination) return { origin: null, destination: null, routeNm: null };
  if (!/^[A-Z]{3,4}$/.test(origin) || !/^[A-Z]{3,4}$/.test(destination))
    return { error: "Enter both airports using three-letter IATA or four-letter ICAO codes." };
  const [from, to] = await Promise.all([lookup(origin), lookup(destination)]);
  if (from.length !== 1 || to.length !== 1) {
    const code = from.length !== 1 ? origin : destination;
    return { error: `Could not identify ${code}. Check the ICAO code and airport import.` };
  }
  if (from[0].icao === to[0].icao) return { error: "Choose two different airports." };
  return { origin: from[0].icao, destination: to[0].icao, routeNm: greatCircleNm(from[0], to[0]) };
}
