import { and, eq, ilike, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";

// ============================================================
// MODULE 06 — Buy-side matching.
// A client's want-list (make/model/state) is matched against the
// registry joined with accumulated flight activity. Quiet aircraft
// rank first: an owner who stopped flying is the most likely seller.
// ============================================================

export type ClientMatch = {
  nNumber: string;
  serialNumber: string;
  make: string | null;
  model: string | null;
  yearMfr: number | null;
  registrantName: string | null;
  regState: string | null;
  daysQuiet: number | null; // null → never seen flying (no signal either way)
  sessions: number;
};

export async function matchesForClient(client: {
  wantMake: string | null;
  wantModel: string | null;
  statePref: string | null;
}): Promise<ClientMatch[]> {
  // Require at least one aircraft criterion — "match everything" is noise.
  if (!client.wantMake && !client.wantModel) return [];

  const reg = schema.faaRegistrations;
  const ref = schema.faaAircraftRef;
  const fa = schema.flightActivity;

  const conds: SQL[] = [];
  if (client.wantMake) conds.push(ilike(ref.make, `%${client.wantMake.trim()}%`));
  if (client.wantModel) conds.push(ilike(ref.model, `%${client.wantModel.trim()}%`));
  if (client.statePref)
    conds.push(eq(reg.state, client.statePref.trim().toUpperCase()));

  const rows = await db
    .select({
      nNumber: reg.nNumber,
      serialNumber: reg.serialNumber,
      make: ref.make,
      model: ref.model,
      yearMfr: reg.yearMfr,
      registrantName: reg.registrantName,
      regState: reg.state,
      lastSeenEpoch: sql<number | null>`extract(epoch from max(${fa.lastSeen}))::double precision`,
      sessions: sql<number>`count(${fa.id})::int`,
    })
    .from(reg)
    .innerJoin(ref, eq(ref.code, reg.mfrMdlCode))
    .leftJoin(fa, eq(fa.icao24, sql`lower(${reg.modeSCodeHex})`))
    .where(and(...conds))
    .groupBy(
      reg.nNumber,
      reg.serialNumber,
      ref.make,
      ref.model,
      reg.yearMfr,
      reg.registrantName,
      reg.state,
    )
    // Quiet-but-once-active first (likeliest sellers), then unknowns,
    // then the actively flying.
    .orderBy(
      sql`case
        when max(${fa.lastSeen}) is null then 1
        when max(${fa.lastSeen}) < now() - interval '21 days' then 0
        else 2
      end`,
      sql`max(${fa.lastSeen}) asc nulls last`,
    )
    .limit(25);

  return rows.map((r) => ({
    nNumber: r.nNumber,
    serialNumber: r.serialNumber,
    make: r.make,
    model: r.model,
    yearMfr: r.yearMfr,
    registrantName: r.registrantName,
    regState: r.regState,
    sessions: r.sessions,
    daysQuiet:
      r.lastSeenEpoch != null
        ? Math.max(0, Math.floor((Date.now() / 1000 - Number(r.lastSeenEpoch)) / 86400))
        : null,
  }));
}

/** Match counts per client for the list view — one query per client is fine
 *  at this scale (clients are dozens, not thousands). */
export async function matchCount(client: {
  wantMake: string | null;
  wantModel: string | null;
  statePref: string | null;
}): Promise<number> {
  if (!client.wantMake && !client.wantModel) return 0;
  const reg = schema.faaRegistrations;
  const ref = schema.faaAircraftRef;
  const conds: SQL[] = [];
  if (client.wantMake) conds.push(ilike(ref.make, `%${client.wantMake.trim()}%`));
  if (client.wantModel) conds.push(ilike(ref.model, `%${client.wantModel.trim()}%`));
  if (client.statePref)
    conds.push(eq(reg.state, client.statePref.trim().toUpperCase()));
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(reg)
    .innerJoin(ref, eq(ref.code, reg.mfrMdlCode))
    .where(and(...conds));
  return row.n;
}
