import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { identifyModel, makeFilter, matchesModelText, modelFilter, variantSql } from "./aircraft-models";
import { dataMode } from "./data-mode";
import { countryFilter, internationalRecords, matchesCountry, worldKey } from "./international";
import { aircraftEstimate, appraise, marketEvidence, type MarketComp } from "./valuation";

type Buyer = typeof schema.clients.$inferSelect;
const reg = schema.faaRegistrations;
const ref = schema.faaAircraftRef;
const listing = schema.listings;
const world = schema.worldAircraft;
const activity = schema.flightActivity;
export const MATCH_PAGE_SIZE = 25;

export function estimateAircraftValue(
  make: string | null | undefined,
  model: string | null | undefined,
  yearMfr: number | null | undefined,
) {
  return appraise({ make, model, yearMfr }).mid;
}

export function requiredRange(buyer: Pick<Buyer, "minRangeNm" | "routeNm">) {
  return Math.max(buyer.minRangeNm ?? 0, buyer.routeNm ?? 0);
}

export function mandateLabel(
  buyer: Pick<
    Buyer,
    "wantMake" | "wantModel" | "minRangeNm" | "routeNm" | "origin" | "destination" | "minPassengers"
  >,
) {
  return (
    [buyer.wantMake, buyer.wantModel].filter(Boolean).join(" ") ||
    (buyer.origin
      ? `${buyer.origin} → ${buyer.destination}`
      : requiredRange(buyer)
        ? `${requiredRange(buyer).toLocaleString("en-US")} nm`
        : `${buyer.minPassengers} passengers`)
  );
}

export function askLabel(confirmedAt: Date | null) {
  return confirmedAt ? "Broker-confirmed ask" : "Recorded ask";
}

export const domesticFields = { make: ref.make, model: ref.model, serial: reg.serialNumber };
export const internationalFields = {
  make: world.manufacturer,
  model: sql<string | null>`coalesce(nullif(trim(${world.model}), ''), ${world.typecode})`,
  serial: world.serialNumber,
};
const worldYear = sql<number | null>`substring(trim(${world.built}) from '^([12][0-9]{3})(?:-|$)')::int`;
const usEligible = and(
  or(isNull(reg.statusCode), inArray(reg.statusCode, ["V", "T"])),
  or(
    isNull(reg.expirationDate),
    eq(reg.expirationDate, "00000000"),
    sql`${reg.expirationDate} >= to_char(current_date, 'YYYYMMDD')`,
  ),
);

function lastSeen(icao: SQL) {
  return dataMode() === "registry"
    ? sql<null>`null`
    : sql<number | null>`(
    select extract(epoch from max(${activity.lastSeen}))::double precision from ${activity} where ${activity.icao24} = ${icao}
  )`;
}

function candidates(orgId: string, international: boolean, conditions: (SQL | undefined)[], focus?: string) {
  if (international) {
    return db
      .select({
        total: sql<number>`(count(*) over())::int`,
        nNumber: sql<string>`coalesce(${world.registration}, ${world.icao24})`,
        serialNumber: world.serialNumber,
        make: world.manufacturer,
        model: internationalFields.model,
        yearMfr: worldYear,
        registrantName: world.owner,
        regState: sql<null>`null`,
        country: world.country,
        icao24: world.icao24,
        source: world.source,
        maxPassengers: world.maxPassengers,
        saleDate: world.saleDate,
        saleCurrency: world.saleCurrency,
        saleCents: world.saleCents,
        askingUsd: sql<null>`null`,
        askConfirmedAt: sql<null>`null`,
        askSource: sql<null>`null`,
        listingUpdatedAt: sql<null>`null`,
        lastSeenEpoch: lastSeen(sql`${world.icao24}`),
      })
      .from(world)
      .where(and(internationalRecords(), ...conditions))
      .orderBy(...(focus ? [sql`case when ${worldKey} = ${focus} or ${world.registration} = ${focus} then 0 else 1 end`] : []), worldKey);
  }
  const icao = sql<string | null>`lower(trim(${reg.modeSCodeHex}))`;
  return db
    .select({
      total: sql<number>`(count(*) over())::int`,
      nNumber: reg.nNumber,
      serialNumber: reg.serialNumber,
      make: ref.make,
      model: ref.model,
      yearMfr: reg.yearMfr,
      registrantName: reg.registrantName,
      regState: reg.state,
      country: sql<string>`'United States'`,
      icao24: icao,
      source: sql<string>`'FAA'`,
      maxPassengers: sql<null>`null`,
      saleDate: sql<null>`null`,
      saleCurrency: sql<null>`null`,
      saleCents: sql<null>`null`,
      askingUsd: listing.askingUsd,
      askConfirmedAt: listing.askConfirmedAt,
      askSource: listing.askSource,
      listingUpdatedAt: listing.updatedAt,
      lastSeenEpoch: lastSeen(icao),
    })
    .from(reg)
    .innerJoin(ref, eq(ref.code, reg.mfrMdlCode))
    .leftJoin(
      listing,
      and(
        eq(listing.nNumber, reg.nNumber),
        eq(listing.organizationId, orgId),
        eq(listing.kind, "sale"),
        eq(listing.status, "active"),
      ),
    )
    .where(and(usEligible, ...conditions))
    .orderBy(
      ...(focus ? [sql`case when ${reg.nNumber} = ${focus} then 0 else 1 end`] : []),
      sql`${listing.askConfirmedAt} desc nulls last`,
      sql`${listing.askingUsd} is null`,
      sql`${listing.updatedAt} desc nulls last`,
      reg.nNumber,
    );
}

type Candidate = Awaited<ReturnType<typeof candidates>>[number];
type PriceSubject = Pick<Candidate, "make" | "model" | "yearMfr">;

function estimatesFor(comps: MarketComp[]) {
  const values = new Map<string, ReturnType<typeof aircraftEstimate>>();
  const now = new Date();
  return (row: PriceSubject) => {
    const key = JSON.stringify([row.make, row.model, row.yearMfr]);
    if (!values.has(key)) values.set(key, aircraftEstimate(row, comps, now));
    return values.get(key) ?? null;
  };
}

async function ownerResponses(orgId: string, tails?: string[]) {
  const c = schema.contacts;
  const log = schema.callLogs;
  const responses = await db
    .selectDistinctOn([c.registryNNumber], {
      tail: c.registryNNumber,
      response: sql<string>`coalesce(${log.sellerResponse}, 'declined')`,
      at: log.createdAt,
    })
    .from(log)
    .innerJoin(c, eq(c.id, log.contactId))
    .where(
      and(
        eq(c.organizationId, orgId),
        eq(log.organizationId, orgId),
        isNotNull(c.registryNNumber),
        or(isNotNull(log.sellerResponse), eq(log.outcome, "not-interested")),
        tails ? inArray(c.registryNNumber, tails) : undefined,
      ),
    )
    .orderBy(c.registryNNumber, desc(log.createdAt), desc(log.id));
  return new Map(responses.map((r) => [r.tail, r]));
}

function toMatches(
  rows: Candidate[],
  international: boolean,
  estimate: ReturnType<typeof estimatesFor>,
  seller?: Awaited<ReturnType<typeof ownerResponses>>,
) {
  return rows.map(({ lastSeenEpoch, ...row }) => {
    const type = identifyModel(row.make, row.model, row.serialNumber);
    const value = estimate({ ...row, model: type.name });
    return {
      ...row,
      usRegistration: !international,
      model: type.name,
      rawModel: row.model,
      profile: type.profile,
      serialRule: type.serialRule,
      seller: seller?.get(row.nNumber),
      source: dataMode() === "sample" ? "Sample data" : row.source,
      estimatedValue: value?.mid ?? null,
      valueLow: value?.low ?? null,
      valueHigh: value?.high ?? null,
      valueConfidence: value?.confidence ?? null,
      compCount: value?.compCount ?? 0,
      lastSeen: lastSeenEpoch == null ? null : new Date(lastSeenEpoch * 1000),
    };
  });
}

export type ClientMatch = Awaited<ReturnType<typeof toMatches>>[number];

export function matchKey(row: ClientMatch) {
  return row.usRegistration ? row.nNumber : (row.icao24 ?? row.nNumber);
}

function active(buyer: Buyer) {
  return (
    buyer.status === "active" &&
    !!(buyer.wantMake || buyer.wantModel || requiredRange(buyer) || buyer.minPassengers)
  );
}

function fits(client: Buyer, row: ClientMatch) {
  const value = row.askingUsd ?? row.estimatedValue;
  const year = new Date().getUTCFullYear();
  return (
    active(client) &&
    (client.scope === "us") === row.usRegistration &&
    (!client.wantMake ||
      row.make?.toLowerCase().includes(client.wantMake.trim().toLowerCase()) ||
      row.profile?.make.toLowerCase() === client.wantMake.trim().toLowerCase()) &&
    (!client.wantModel || matchesModelText(client.wantModel, row.make, row.rawModel, row.serialNumber)) &&
    (!client.statePref || row.regState === client.statePref.toUpperCase()) &&
    (!client.countryPref || matchesCountry(client.countryPref, row.country)) &&
    (client.maxAgeYears == null ||
      (row.yearMfr != null && row.yearMfr >= year - client.maxAgeYears && row.yearMfr <= year)) &&
    (row.profile?.rangeNm ?? 0) >= requiredRange(client) &&
    (row.maxPassengers ?? row.profile?.passengers ?? 0) >= (client.minPassengers ?? 0) &&
    (client.priceBasis === "any" || row.askingUsd != null) &&
    (client.priceBasis !== "confirmed" || (row.askConfirmedAt != null && !!row.askSource)) &&
    (client.budgetUsd == null || (value != null && value <= client.budgetUsd))
  );
}

export async function matchesForClient(client: Buyer, focus?: string, page = 1): Promise<ClientMatch[]> {
  if (!active(client)) return [];
  const international = client.scope === "world";
  if (international && (client.statePref || client.priceBasis !== "any")) return [];
  const fields = international ? internationalFields : domesticFields;
  const year = international ? worldYear : reg.yearMfr;
  const nowYear = new Date().getUTCFullYear();
  const model = client.wantModel ?? "";
  const range = requiredRange(client);
  const specFilter = modelFilter(fields, model, range, client.minPassengers ?? 0);
  const conditions = [
    client.wantMake ? makeFilter(fields, client.wantMake) : undefined,
    international && client.minPassengers
      ? or(
          and(gte(world.maxPassengers, client.minPassengers), modelFilter(fields, model, range)),
          and(isNull(world.maxPassengers), specFilter),
        )
      : specFilter,
    client.statePref ? eq(reg.state, client.statePref.trim().toUpperCase()) : undefined,
    international && client.countryPref ? countryFilter(client.countryPref) : undefined,
    client.maxAgeYears == null
      ? undefined
      : sql`${year} between ${nowYear - client.maxAgeYears} and ${nowYear}`,
  ];
  const budget = client.budgetUsd;
  const variant = variantSql(fields);
  const distinctTypes = { make: fields.make, model: variant, yearMfr: year };
  const filterEstimates = client.priceBasis === "any" && budget != null;
  const [comps, types] = await Promise.all([
    marketEvidence(client.organizationId),
    !filterEstimates
      ? []
      : international
        ? db
            .selectDistinct(distinctTypes)
            .from(world)
            .where(and(internationalRecords(), ...conditions))
        : db
            .selectDistinct(distinctTypes)
            .from(reg)
            .innerJoin(ref, eq(ref.code, reg.mfrMdlCode))
            .where(and(usEligible, ...conditions)),
  ]);
  const estimate = estimatesFor(comps);
  if (filterEstimates) {
    // Price distinct variants/years once. Apply the budget before pagination, never over a sample of tails.
    const eligible = types.filter((type) => (estimate(type)?.mid ?? Infinity) <= budget);
    const inBudget = sql`(${fields.make}, ${variant}, ${year}) in (
      select make, model, "yearMfr" from jsonb_to_recordset(${JSON.stringify(eligible)}::jsonb)
      as eligible(make text, model text, "yearMfr" int)
    )`;
    conditions.push(
      international ? inBudget : or(lte(listing.askingUsd, budget), and(isNull(listing.askingUsd), inBudget)),
    );
  } else if (client.priceBasis !== "any") {
    conditions.push(isNotNull(listing.askingUsd));
    if (budget != null) conditions.push(lte(listing.askingUsd, budget));
    if (client.priceBasis === "confirmed")
      conditions.push(isNotNull(listing.askConfirmedAt), isNotNull(listing.askSource));
  }
  const rows = await candidates(client.organizationId, international, conditions, focus)
    .limit(MATCH_PAGE_SIZE + 1)
    .offset((page - 1) * MATCH_PAGE_SIZE);
  const responses =
    !international && rows.length
      ? await ownerResponses(
          client.organizationId,
          rows.map((r) => r.nNumber),
        )
      : undefined;
  return toMatches(rows, international, estimate, responses);
}

/** Prioritize documented prices and explicit seller responses, never gaps in flight coverage. */
export async function priorityMatch(
  orgId: string,
  buyers: Buyer[],
  watched: string[],
  worldKeys: string[] = [],
) {
  const ranked = buyers
    .filter((b) => b.organizationId === orgId && active(b))
    .sort(
      (a, b) =>
        Number(!!b.wantModel) - Number(!!a.wantModel) ||
        Number(!!b.budgetUsd) - Number(!!a.budgetUsd) ||
        b.createdAt.getTime() - a.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    );
  if (!ranked.length) return null;
  const [listings, responses] = await Promise.all([
    db
      .select({ tail: listing.nNumber })
      .from(listing)
      .where(and(eq(listing.organizationId, orgId), eq(listing.kind, "sale"), eq(listing.status, "active"))),
    ownerResponses(orgId),
  ]);
  const willing = [...responses.values()].flatMap((r) => (r.tail && r.response === "open" ? [r.tail] : []));
  const tails = [...new Set([...watched, ...listings.map((r) => r.tail), ...willing])];
  if (!tails.length && !worldKeys.length) return null;
  const [usRows, worldRows, comps] = await Promise.all([
    tails.length ? candidates(orgId, false, [inArray(reg.nNumber, tails)]) : [],
    worldKeys.length ? candidates(orgId, true, [inArray(worldKey, worldKeys)]) : [],
    marketEvidence(orgId),
  ]);
  const estimate = estimatesFor(comps);
  const rows = [...toMatches(usRows, false, estimate, responses), ...toMatches(worldRows, true, estimate)];
  const score = (r: ClientMatch) =>
    Number(!!r.askConfirmedAt) * 4 + Number(r.seller?.response === "open") * 2 + Number(r.askingUsd != null);
  for (const aircraft of rows.sort((a, b) => score(b) - score(a))) {
    if (aircraft.seller?.response === "declined") continue;
    const buyer = ranked.find((client) => fits(client, aircraft));
    if (buyer) return { aircraft, buyer };
  }
  return null;
}
