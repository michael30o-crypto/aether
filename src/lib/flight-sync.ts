import { and, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Flight activity sync — two layers:
 *
 * 1. LIVE (anonymous, always works): OpenSky /states/all filtered to watched
 *    airframes. Each observation is merged into an activity window, so the
 *    platform builds its own utilization history from day one.
 *
 * 2. HISTORY (optional): OpenSky /flights/aircraft backfills the last 30 days
 *    per airframe. Requires free OpenSky account credentials in
 *    OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET. Verified Aug 2026: this
 *    endpoint returns 403 without auth.
 */

const API = "https://opensky-network.org/api";
const TOKEN_URL =
  "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token";
// Pings within this window are treated as the same flight/activity session.
const MERGE_WINDOW_MS = 6 * 60 * 60 * 1000;

type LiveState = {
  icao24: string;
  callsign: string | null;
  onGround: boolean;
};

async function getToken(): Promise<string | null> {
  const id = process.env.OPENSKY_CLIENT_ID;
  const secret = process.env.OPENSKY_CLIENT_SECRET;
  if (!id || !secret) return null;
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: id,
      client_secret: secret,
    }),
  });
  if (!res.ok) throw new Error(`OpenSky auth failed: HTTP ${res.status}`);
  const json = (await res.json()) as { access_token: string };
  return json.access_token;
}

async function fetchLiveStates(icaos: string[]): Promise<LiveState[]> {
  if (icaos.length === 0) return [];
  const qs = icaos.map((i) => `icao24=${encodeURIComponent(i)}`).join("&");
  const res = await fetch(`${API}/states/all?${qs}`);
  if (!res.ok) throw new Error(`OpenSky states failed: HTTP ${res.status}`);
  const json = (await res.json()) as { states: unknown[][] | null };
  return (json.states ?? []).map((s) => ({
    icao24: String(s[0]).toLowerCase(),
    callsign: s[1] ? String(s[1]).trim() || null : null,
    onGround: Boolean(s[8]),
  }));
}

async function recordLiveObservation(state: LiveState, now: Date) {
  const cutoff = new Date(now.getTime() - MERGE_WINDOW_MS);
  const [open] = await db
    .select()
    .from(schema.flightActivity)
    .where(
      and(
        eq(schema.flightActivity.icao24, state.icao24),
        eq(schema.flightActivity.source, "opensky-live"),
        gte(schema.flightActivity.lastSeen, cutoff),
      ),
    )
    .limit(1);
  if (open) {
    await db
      .update(schema.flightActivity)
      .set({ lastSeen: now, callsign: state.callsign ?? open.callsign })
      .where(eq(schema.flightActivity.id, open.id));
  } else {
    await db.insert(schema.flightActivity).values({
      icao24: state.icao24,
      firstSeen: now,
      lastSeen: now,
      callsign: state.callsign,
      source: "opensky-live",
    });
  }
}

async function backfillHistory(icao24: string, token: string): Promise<number> {
  const end = Math.floor(Date.now() / 1000);
  const begin = end - 30 * 24 * 3600; // API max window: 30 days
  const res = await fetch(
    `${API}/flights/aircraft?icao24=${icao24}&begin=${begin}&end=${end}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (res.status === 404) return 0; // no flights in window
  if (!res.ok) throw new Error(`OpenSky flights failed: HTTP ${res.status}`);
  const flights = (await res.json()) as {
    icao24: string;
    firstSeen: number;
    lastSeen: number;
    callsign: string | null;
    estDepartureAirport: string | null;
    estArrivalAirport: string | null;
  }[];
  let added = 0;
  for (const f of flights) {
    const firstSeen = new Date(f.firstSeen * 1000);
    const dupe = await db
      .select({ id: schema.flightActivity.id })
      .from(schema.flightActivity)
      .where(
        and(
          eq(schema.flightActivity.icao24, icao24),
          eq(schema.flightActivity.source, "opensky-history"),
          eq(schema.flightActivity.firstSeen, firstSeen),
        ),
      )
      .limit(1);
    if (dupe.length > 0) continue;
    await db.insert(schema.flightActivity).values({
      icao24,
      firstSeen,
      lastSeen: new Date(f.lastSeen * 1000),
      callsign: f.callsign?.trim() || null,
      depAirport: f.estDepartureAirport,
      arrAirport: f.estArrivalAirport,
      source: "opensky-history",
    });
    added++;
  }
  return added;
}

export type SyncResult = {
  watched: number;
  liveSeen: number;
  historyFlights: number;
  historyEnabled: boolean;
};

export async function syncFlights(): Promise<SyncResult> {
  const watched = await db
    .selectDistinct({ icao24: schema.aircraftWatch.icao24 })
    .from(schema.aircraftWatch);
  const icaos = watched.map((w) => w.icao24);
  const now = new Date();

  const [run] = await db
    .insert(schema.ingestRuns)
    .values({ source: "flight-sync" })
    .returning();

  try {
    const states = await fetchLiveStates(icaos);
    for (const s of states) await recordLiveObservation(s, now);

    const token = await getToken();
    let historyFlights = 0;
    if (token) {
      for (const icao of icaos) {
        historyFlights += await backfillHistory(icao, token);
      }
    }

    const result: SyncResult = {
      watched: icaos.length,
      liveSeen: states.length,
      historyFlights,
      historyEnabled: token !== null,
    };
    await db
      .update(schema.ingestRuns)
      .set({
        status: "ok",
        rowCount: states.length + historyFlights,
        finishedAt: new Date(),
        note: `${icaos.length} watched, ${states.length} live, ${historyFlights} history flights${token ? "" : " (history off: no OpenSky creds)"}`,
      })
      .where(eq(schema.ingestRuns.id, run.id));
    return result;
  } catch (err) {
    await db
      .update(schema.ingestRuns)
      .set({ status: "failed", finishedAt: new Date(), note: String(err) })
      .where(eq(schema.ingestRuns.id, run.id));
    throw err;
  }
}

export type AircraftSignal = {
  watchId: string;
  nNumber: string;
  icao24: string;
  label: string | null;
  lastSeen: Date | null;
  activity30d: number;
  daysQuiet: number | null;
  signal: "ACTIVE" | "SLOWING" | "GONE QUIET" | "NO DATA";
};

export async function computeSignals(orgId: string): Promise<AircraftSignal[]> {
  const rows = await db
    .select({
      watchId: schema.aircraftWatch.id,
      nNumber: schema.aircraftWatch.nNumber,
      icao24: schema.aircraftWatch.icao24,
      label: schema.aircraftWatch.label,
      // epoch seconds — avoids naive-timestamp/local-time parsing bugs
      lastSeenEpoch: sql<number | null>`extract(epoch from max(${schema.flightActivity.lastSeen}))::double precision`,
      activity30d: sql<number>`count(${schema.flightActivity.id}) filter (where ${schema.flightActivity.lastSeen} > now() - interval '30 days')::int`,
    })
    .from(schema.aircraftWatch)
    .leftJoin(
      schema.flightActivity,
      eq(schema.flightActivity.icao24, schema.aircraftWatch.icao24),
    )
    .where(eq(schema.aircraftWatch.organizationId, orgId))
    .groupBy(
      schema.aircraftWatch.id,
      schema.aircraftWatch.nNumber,
      schema.aircraftWatch.icao24,
      schema.aircraftWatch.label,
    );

  return rows.map((r) => {
    const lastSeen =
      r.lastSeenEpoch != null ? new Date(Number(r.lastSeenEpoch) * 1000) : null;
    const daysQuiet = lastSeen
      ? Math.max(0, Math.floor((Date.now() - lastSeen.getTime()) / 86400000))
      : null;
    let signal: AircraftSignal["signal"];
    if (daysQuiet === null) signal = "NO DATA";
    else if (daysQuiet > 45) signal = "GONE QUIET";
    else if (daysQuiet > 21) signal = "SLOWING";
    else signal = "ACTIVE";
    return {
      watchId: r.watchId,
      nNumber: r.nNumber,
      icao24: r.icao24,
      label: r.label,
      activity30d: r.activity30d,
      lastSeen,
      daysQuiet,
      signal,
    };
  });
}
