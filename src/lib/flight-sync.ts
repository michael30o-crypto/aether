import { and, eq, gte, ilike, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { dataMode, requireOpenSky } from "./data-mode";

/**
 * Flight activity sync — FULL-SKY mode.
 *
 * 1. LIVE (subject to coverage and quota): one OpenSky /states/all call returns
 *    every aircraft transmitting worldwide (~8-10K at any moment). We join
 *    that against the entire FAA registry locally (via Mode S hex) and log
 *    activity for EVERY US-registered aircraft seen — not just the watchlist.
 *    Run it on a schedule and the platform builds utilization history for the
 *    whole market. "Which jets stopped flying?" becomes a database query.
 *
 * 2. HISTORY (optional): OpenSky /flights/aircraft backfills the last 30 days
 *    for watched airframes. Requires an authorized account and credentials.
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
  if (!id && !secret) return null;
  if (!id || !secret) throw new Error("Configure both OpenSky credentials for history, or neither.");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    signal: AbortSignal.timeout(12_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: id,
      client_secret: secret,
    }),
  });
  if (!res.ok) throw new Error(`OpenSky auth failed: HTTP ${res.status}`);
  const json: { access_token?: string } = await res.json();
  if (!json.access_token || typeof json.access_token !== "string") throw new Error("OpenSky did not return a token.");
  return json.access_token;
}

/** Fetch the entire live sky in one call (anonymous-friendly). */
async function fetchFullSky(): Promise<LiveState[]> {
  const res = await fetch(`${API}/states/all`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`OpenSky states failed: HTTP ${res.status}`);
  const json = (await res.json()) as { states: unknown[][] | null };
  if (!json.states?.length) throw new Error("OpenSky returned no observations.");
  return json.states.map((s) => ({
    icao24: String(s[0]).toLowerCase(),
    callsign: s[1] ? String(s[1]).trim() || null : null,
    onGround: Boolean(s[8]),
  }));
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Match live icao24s against the FAA registry (Mode S hex). */
async function matchRegistry(icaos: string[]): Promise<Set<string>> {
  const matched = new Set<string>();
  for (const part of chunk(icaos, 2000)) {
    const rows = await db
      .select({
        icao: sql<string>`lower(${schema.faaRegistrations.modeSCodeHex})`,
      })
      .from(schema.faaRegistrations)
      .where(
        inArray(sql`lower(${schema.faaRegistrations.modeSCodeHex})`, part),
      );
    for (const r of rows) matched.add(r.icao);
  }
  return matched;
}

/** Match live icao24s against the worldwide registry (OpenSky metadata). */
async function matchWorld(icaos: string[]): Promise<Set<string>> {
  const matched = new Set<string>();
  for (const part of chunk(icaos, 2000)) {
    const rows = await db
      .select({ icao: schema.worldAircraft.icao24 })
      .from(schema.worldAircraft)
      .where(inArray(schema.worldAircraft.icao24, part));
    for (const r of rows) if (r.icao) matched.add(r.icao);
  }
  return matched;
}

/** Merge observations into activity sessions, in batches. */
async function recordObservations(
  states: LiveState[],
  now: Date,
): Promise<{ updated: number; created: number }> {
  if (states.length === 0) return { updated: 0, created: 0 };
  const cutoff = new Date(now.getTime() - MERGE_WINDOW_MS);
  const byIcao = new Map(states.map((s) => [s.icao24, s]));
  const icaos = [...byIcao.keys()];

  // Find open sessions (seen within the merge window) for these airframes.
  const openIds: string[] = [];
  const openIcaos = new Set<string>();
  for (const part of chunk(icaos, 2000)) {
    const rows = await db
      .select({
        id: schema.flightActivity.id,
        icao24: schema.flightActivity.icao24,
      })
      .from(schema.flightActivity)
      .where(
        and(
          eq(schema.flightActivity.source, "opensky-live"),
          gte(schema.flightActivity.lastSeen, cutoff),
          inArray(schema.flightActivity.icao24, part),
        ),
      );
    for (const r of rows) {
      if (!openIcaos.has(r.icao24)) {
        openIcaos.add(r.icao24);
        openIds.push(r.id);
      }
    }
  }

  // Extend open sessions.
  for (const part of chunk(openIds, 2000)) {
    await db
      .update(schema.flightActivity)
      .set({ lastSeen: now })
      .where(inArray(schema.flightActivity.id, part));
  }

  // Open new sessions for the rest.
  const fresh = icaos.filter((i) => !openIcaos.has(i));
  for (const part of chunk(fresh, 500)) {
    await db.insert(schema.flightActivity).values(
      part.map((icao) => ({
        icao24: icao,
        firstSeen: now,
        lastSeen: now,
        callsign: byIcao.get(icao)?.callsign ?? null,
        source: "opensky-live",
      })),
    );
  }
  return { updated: openIds.length, created: fresh.length };
}

// OpenSky /flights/aircraft rejects windows of ~1 day or more (HTTP 400,
// verified live — the docs' "2 days" is stale), and flight data only appears
// after a nightly batch job. Credits are billed by calendar-day partitions:
// a window inside one UTC day costs 4 credits, crossing a boundary costs 30.
// So: walk UTC-day-aligned windows up to the last UTC midnight, remember how
// far each aircraft is covered, stop the whole run on 429, and cap calls per
// run so a 30-min auto-sync spends the daily quota gradually.
const HISTORY_DAYS = 30;
const HISTORY_CALL_BUDGET = 60; // per sync run (~240 credits of the 4000/day quota)

class RateLimitError extends Error {
  constructor() {
    super("OpenSky rate limit hit (429)");
  }
}

async function backfillHistory(
  icao24: string,
  coveredThrough: Date | null,
  token: string,
  budget: { calls: number },
): Promise<number> {
  const nowS = Math.floor(Date.now() / 1000);
  const ceiling = nowS - (nowS % 86400); // last UTC midnight — no data beyond this
  const covered = coveredThrough ? coveredThrough.getTime() / 1000 : 0;
  if (covered >= ceiling) return 0;

  let day = Math.max(ceiling - HISTORY_DAYS * 86400, covered);

  let added = 0;
  while (day < ceiling) {
    if (budget.calls <= 0) return added; // spend the rest next run
    budget.calls--;
    const end = day + 86399;
    const res = await fetch(
      `${API}/flights/aircraft?icao24=${icao24}&begin=${day}&end=${end}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000) },
    );
    if (res.status === 429) throw new RateLimitError();
    if (res.status !== 404) {
      // 404 = no flights that day; anything else non-ok is a real failure
      if (!res.ok) throw new Error(`OpenSky flights failed: HTTP ${res.status}`);
      const flights = (await res.json()) as {
        icao24: string;
        firstSeen: number;
        lastSeen: number;
        callsign: string | null;
        estDepartureAirport: string | null;
        estArrivalAirport: string | null;
      }[];
      added += await storeHistoryFlights(icao24, flights);
    }
    day += 86400;
    const progress = schema.flightHistoryProgress;
    const next = new Date(day * 1000);
    await db.insert(progress).values({ icao24, coveredThrough: next }).onConflictDoUpdate({
      target: progress.icao24, set: { coveredThrough: next },
    });
  }
  return added;
}

async function storeHistoryFlights(
  icao24: string,
  flights: {
    firstSeen: number;
    lastSeen: number;
    callsign: string | null;
    estDepartureAirport: string | null;
    estArrivalAirport: string | null;
  }[],
): Promise<number> {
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
  skySeen: number;
  registryMatched: number;
  worldMatched: number;
  sessionsExtended: number;
  sessionsOpened: number;
  watched: number;
  historyFlights: number;
  historyEnabled: boolean;
  historyErrors: number;
};

export async function syncFlights(): Promise<SyncResult> {
  requireOpenSky();
  const runs = schema.ingestRuns;
  // Only hold the lock while claiming a run, never during network calls.
  const run = await db.transaction(async (tx) => {
    await tx.execute(sql`lock table ingest_runs in share row exclusive mode`);
    const running = and(eq(runs.source, "flight-sync"), eq(runs.status, "running"));
    await tx.update(runs).set({ status: "failed", finishedAt: new Date(), note: "Sync timed out." })
      .where(and(running, sql`${runs.startedAt} < now() - interval '30 minutes'`));
    const [existing] = await tx.select({ id: runs.id }).from(runs).where(running).limit(1);
    if (existing) throw new Error("A flight sync is already in progress.");
    const [claim] = await tx.insert(runs).values({ source: "flight-sync" }).returning();
    return claim;
  });

  try {
    const w = schema.aircraftWatch;
    const progress = schema.flightHistoryProgress;
    const watched = await db.selectDistinct({ icao24: w.icao24, coveredThrough: progress.coveredThrough })
      .from(w).leftJoin(progress, eq(w.icao24, progress.icao24))
      .where(isNotNull(w.icao24))
      .orderBy(sql`${progress.coveredThrough} asc nulls first`, w.icao24);
    const now = new Date();
    // Full sky → join against the whole FAA registry locally, then match
    // the remainder against the worldwide registry (~520K aircraft).
    const sky = await fetchFullSky();
    const icaos = sky.map((s) => s.icao24);
    const matched = await matchRegistry(icaos);
    const worldMatchedSet = await matchWorld(
      icaos.filter((i) => !matched.has(i)),
    );
    const usStates = sky.filter((s) => matched.has(s.icao24));
    const worldStates = sky.filter((s) => worldMatchedSet.has(s.icao24));
    const { updated, created } = await recordObservations(
      [...usStates, ...worldStates],
      now,
    );

    const token = await getToken();
    let historyFlights = 0;
    let historyErrors = 0;
    if (token) {
      const budget = { calls: HISTORY_CALL_BUDGET };
      for (const { icao24, coveredThrough } of watched) {
        if (!icao24) continue;
        if (!budget.calls) break;
        try {
          historyFlights += await backfillHistory(icao24, coveredThrough, token, budget);
        } catch (err) {
          // History is best-effort — never let it kill live recording.
          historyErrors++;
          console.error("[flight-sync] history backfill failed", err instanceof Error ? err.name : "Unknown error");
          if (err instanceof RateLimitError) break; // quota gone — stop for this run
        }
      }
    }

    const result: SyncResult = {
      skySeen: sky.length,
      registryMatched: usStates.length,
      worldMatched: worldStates.length,
      sessionsExtended: updated,
      sessionsOpened: created,
      watched: watched.length,
      historyFlights,
      historyEnabled: token !== null,
      historyErrors,
    };
    await db
      .update(schema.ingestRuns)
      .set({
        status: historyErrors ? "partial" : "ok",
        rowCount: usStates.length + worldStates.length + historyFlights,
        finishedAt: new Date(),
        note: `${sky.length} in the sky, ${usStates.length} matched US registry + ${worldStates.length} worldwide (${created} new sessions, ${updated} extended), ${historyFlights} history flights${historyErrors ? ` (${historyErrors} history errors)` : ""}${token ? "" : " (history off: no OpenSky creds)"}`,
      })
      .where(and(eq(runs.id, run.id), eq(runs.status, "running")));
    return result;
  } catch (err) {
    const status = err instanceof Error && err.message.match(/^OpenSky (?:states|auth) failed: HTTP (\d{3})$/);
    const note = status ? `OpenSky returned HTTP ${status[1]}.` : "Sync failed. Check the worker and database.";
    await db.update(runs).set({ status: "failed", finishedAt: new Date(), note })
      .where(and(eq(runs.id, run.id), eq(runs.status, "running")));
    throw err;
  }
}

export type AircraftSignal = {
  watchId: string;
  nNumber: string;
  icao24: string | null;
  label: string | null;
  owner: string | null;
  model: string | null;
  year: number | null;
  askingUsd: number | null;
  usRegistration: boolean;
  lastSeen: Date | null;
  activity30d: number;
  daysQuiet: number | null;
  signal: "ACTIVE" | "SLOWING" | "GONE QUIET" | "NO DATA";
};

export async function computeSignals(orgId: string): Promise<AircraftSignal[]> {
  const r = schema.faaRegistrations;
  const a = schema.faaAircraftRef;
  const l = schema.listings;
  const rows = await db
    .select({
      watchId: schema.aircraftWatch.id,
      nNumber: schema.aircraftWatch.nNumber,
      icao24: schema.aircraftWatch.icao24,
      label: schema.aircraftWatch.label,
      registration: r.nNumber,
      owner: r.registrantName,
      model: a.model,
      year: r.yearMfr,
      askingUsd: l.askingUsd,
      // epoch seconds — avoids naive-timestamp/local-time parsing bugs
      lastSeenEpoch: sql<number | null>`extract(epoch from max(${schema.flightActivity.lastSeen}))::double precision`,
      activity30d: sql<number>`count(${schema.flightActivity.id}) filter (where ${schema.flightActivity.lastSeen} > now() - interval '30 days')::int`,
    })
    .from(schema.aircraftWatch)
    .leftJoin(r, and(eq(r.nNumber, schema.aircraftWatch.nNumber),
      eq(sql`lower(trim(${r.modeSCodeHex}))`, schema.aircraftWatch.icao24)))
    .leftJoin(a, eq(a.code, r.mfrMdlCode))
    .leftJoin(l, and(eq(l.nNumber, r.nNumber), eq(l.organizationId, orgId),
      eq(l.kind, "sale"), eq(l.status, "active")))
    .leftJoin(
      schema.flightActivity,
      dataMode() === "registry" ? sql`false` : eq(schema.flightActivity.icao24, schema.aircraftWatch.icao24),
    )
    .where(eq(schema.aircraftWatch.organizationId, orgId))
    .groupBy(
      schema.aircraftWatch.id,
      schema.aircraftWatch.nNumber,
      schema.aircraftWatch.icao24,
      schema.aircraftWatch.label,
      r.nNumber, r.registrantName, a.model, r.yearMfr, l.askingUsd,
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
      usRegistration: r.registration != null,
      owner: r.owner,
      model: r.model,
      year: r.year,
      askingUsd: r.askingUsd,
      activity30d: r.activity30d,
      lastSeen,
      daysQuiet,
      signal,
    };
  });
}

/** Whole-market coverage stats from full-sky syncs. */
export async function fleetStats() {
  if (dataMode() === "registry") return { seen24h: 0, seenTotal: 0 };
  const [row] = await db
    .select({
      seen24h: sql<number>`count(distinct ${schema.flightActivity.icao24}) filter (where ${schema.flightActivity.lastSeen} > now() - interval '24 hours')::int`,
      seenTotal: sql<number>`count(distinct ${schema.flightActivity.icao24})::int`,
      sessions: sql<number>`count(*)::int`,
    })
    .from(schema.flightActivity);
  return row;
}

export type MarketRow = {
  icao24: string;
  nNumber: string;
  registrantName: string | null;
  registrantType: string | null;
  regState: string | null;
  make: string | null;
  model: string | null;
  sessions: number;
  lastSeenEpoch: number;
  daysQuiet: number;
};

/**
 * Market scan — the payoff of full-sky syncing. Joins accumulated flight
 * activity against the FAA registry so you can ask, across the ENTIRE fleet:
 *   active → "who is flying right now, and who owns it?"
 *   quiet  → "who used to fly but has gone silent?" (sell-side leads)
 */
export async function marketScan(opts: {
  mode: "active" | "quiet";
  make?: string;
  model?: string;
  state?: string;
  quietDays?: number;
}): Promise<MarketRow[]> {
  const reg = schema.faaRegistrations;
  const ref = schema.faaAircraftRef;
  const fa = schema.flightActivity;

  const conds = [];
  if (opts.make) conds.push(ilike(ref.make, `%${opts.make}%`));
  if (opts.model) conds.push(ilike(ref.model, `%${opts.model}%`));
  if (opts.state) conds.push(eq(reg.state, opts.state.toUpperCase()));

  const quietDays = Math.max(1, Math.min(365, opts.quietDays ?? 21));
  const lastSeen = sql`max(${fa.lastSeen})`;

  const rows = await db
    .select({
      icao24: fa.icao24,
      nNumber: reg.nNumber,
      registrantName: reg.registrantName,
      registrantType: reg.registrantType,
      regState: reg.state,
      make: ref.make,
      model: ref.model,
      sessions: sql<number>`count(*)::int`,
      lastSeenEpoch: sql<number>`extract(epoch from max(${fa.lastSeen}))::double precision`,
    })
    .from(fa)
    .innerJoin(reg, eq(sql`lower(${reg.modeSCodeHex})`, fa.icao24))
    .leftJoin(ref, eq(ref.code, reg.mfrMdlCode))
    .where(conds.length > 0 ? and(...conds) : undefined)
    .groupBy(
      fa.icao24,
      reg.nNumber,
      reg.registrantName,
      reg.registrantType,
      reg.state,
      ref.make,
      ref.model,
    )
    .having(
      opts.mode === "active"
        ? sql`${lastSeen} > now() - interval '24 hours'`
        : sql`${lastSeen} < now() - make_interval(days => ${quietDays})`,
    )
    .orderBy(
      opts.mode === "active"
        ? sql`count(*) desc, max(${fa.lastSeen}) desc`
        : sql`max(${fa.lastSeen}) asc`,
    )
    .limit(100);

  const nowEpoch = Date.now() / 1000;
  return rows.map((r) => ({
    ...r,
    daysQuiet: Math.max(
      0,
      Math.floor((nowEpoch - r.lastSeenEpoch) / 86400),
    ),
  }));
}

export type MarketWorldRow = {
  icao24: string;
  registration: string | null;
  manufacturer: string | null;
  model: string | null;
  operator: string | null;
  owner: string | null;
  country: string | null;
  sessions: number;
  lastSeenEpoch: number;
  daysQuiet: number;
};

/** Market scan against the worldwide (non-US) registry. */
export async function marketScanWorld(opts: {
  mode: "active" | "quiet";
  make?: string;
  model?: string;
  country?: string;
  quietDays?: number;
}): Promise<MarketWorldRow[]> {
  const wa = schema.worldAircraft;
  const fa = schema.flightActivity;

  const conds = [sql`${wa.country} is distinct from 'United States'`];
  if (opts.make) conds.push(ilike(wa.manufacturer, `%${opts.make}%`));
  if (opts.model)
    conds.push(
      sql`(${ilike(wa.model, `%${opts.model}%`)} or ${ilike(wa.typecode, `%${opts.model}%`)})`,
    );
  if (opts.country) conds.push(ilike(wa.country, `%${opts.country}%`));

  const quietDays = Math.max(1, Math.min(365, opts.quietDays ?? 21));
  const lastSeen = sql`max(${fa.lastSeen})`;

  const rows = await db
    .select({
      icao24: fa.icao24,
      registration: wa.registration,
      manufacturer: wa.manufacturer,
      model: wa.model,
      operator: wa.operator,
      owner: wa.owner,
      country: wa.country,
      sessions: sql<number>`count(*)::int`,
      lastSeenEpoch: sql<number>`extract(epoch from max(${fa.lastSeen}))::double precision`,
    })
    .from(fa)
    .innerJoin(wa, eq(wa.icao24, fa.icao24))
    .where(and(...conds))
    .groupBy(
      fa.icao24,
      wa.registration,
      wa.manufacturer,
      wa.model,
      wa.operator,
      wa.owner,
      wa.country,
    )
    .having(
      opts.mode === "active"
        ? sql`${lastSeen} > now() - interval '24 hours'`
        : sql`${lastSeen} < now() - make_interval(days => ${quietDays})`,
    )
    .orderBy(
      opts.mode === "active"
        ? sql`count(*) desc, max(${fa.lastSeen}) desc`
        : sql`max(${fa.lastSeen}) asc`,
    )
    .limit(100);

  const nowEpoch = Date.now() / 1000;
  return rows.map((r) => ({
    ...r,
    daysQuiet: Math.max(0, Math.floor((nowEpoch - r.lastSeenEpoch) / 86400)),
  }));
}
