import { and, desc, eq, gte, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { identifyModel } from "./aircraft-models";
import { dataMode } from "./data-mode";

// ============================================================
// MODULE 11 — Market valuation engine.
// Comps-first appraisal: real market observations (sold prices and
// asking prices imported from Controller, JETNET/AMSTAT, VREF,
// broker reports — plus the broker's own priced listings) drive the
// number. Each comp is adjusted to the subject's age on the class
// depreciation curve, then weighted by recency and price type
// (sold > asking). The model-baseline curve is the fallback when no
// real data exists for a type, and the output always states which
// layer produced it.
// ============================================================

export type AircraftClass =
  | "heavy-jet"
  | "super-midsize-jet"
  | "midsize-jet"
  | "light-jet"
  | "turboprop"
  | "piston"
  | "unknown";

export type MarketComp = {
  make: string | null;
  model: string | null;
  yearMfr: number | null;
  priceUsd: number;
  priceType: string; // asking | sold
  observedAt: Date;
};

export type Appraisal = {
  low: number;
  mid: number;
  high: number;
  cls: AircraftClass;
  confidence: "high" | "medium" | "low";
  basis: string[]; // human-readable audit trail of how the number was built
  compCount: number;
};

export function normalizeType(value: string | null | undefined): string {
  return (value ?? "").replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();
}

// Reference new-unit prices (USD) by type — the fallback layer and the
// age-adjustment backbone. First pattern match wins, so specific models
// must precede family fallbacks.
const BASELINES: Array<{ pattern: RegExp; newUsd: number; cls: AircraftClass }> = [
  // Gulfstream
  { pattern: /\bg ?700\b/, newUsd: 78_000_000, cls: "heavy-jet" },
  { pattern: /\bg ?650(?: ?er)?\b/, newUsd: 70_000_000, cls: "heavy-jet" },
  { pattern: /gulfstream.*g ?600/, newUsd: 58_000_000, cls: "heavy-jet" },
  { pattern: /\bg ?550\b/, newUsd: 62_000_000, cls: "heavy-jet" },
  { pattern: /gulfstream.*g ?500/, newUsd: 49_000_000, cls: "heavy-jet" },
  { pattern: /gulfstream.*g ?450/, newUsd: 43_000_000, cls: "heavy-jet" },
  { pattern: /gulfstream.*g ?400|gulfstream.*g ?iv|g ?iv/, newUsd: 36_000_000, cls: "heavy-jet" },
  { pattern: /gulfstream.*g ?280/, newUsd: 24_500_000, cls: "super-midsize-jet" },
  { pattern: /gulfstream.*g ?v\b(?! sp)|gulfstream v$/, newUsd: 45_000_000, cls: "heavy-jet" },
  // Bombardier
  { pattern: /global ?7500/, newUsd: 75_000_000, cls: "heavy-jet" },
  { pattern: /global ?6[05]00/, newUsd: 58_000_000, cls: "heavy-jet" },
  { pattern: /global ?5[05]00/, newUsd: 50_000_000, cls: "heavy-jet" },
  { pattern: /global ?express|global\b|bd ?700/, newUsd: 47_000_000, cls: "heavy-jet" },
  { pattern: /challenger ?6[05][045]|cl ?600/, newUsd: 32_000_000, cls: "heavy-jet" },
  { pattern: /challenger ?3[05]0{1,2}|bd ?100/, newUsd: 27_000_000, cls: "super-midsize-jet" },
  { pattern: /challenger ?850/, newUsd: 32_000_000, cls: "heavy-jet" },
  // Dassault
  { pattern: /falcon ?8x/, newUsd: 59_000_000, cls: "heavy-jet" },
  { pattern: /falcon ?7x/, newUsd: 54_000_000, cls: "heavy-jet" },
  { pattern: /falcon ?6x/, newUsd: 55_000_000, cls: "heavy-jet" },
  { pattern: /falcon ?900/, newUsd: 44_000_000, cls: "heavy-jet" },
  { pattern: /falcon ?2000/, newUsd: 35_000_000, cls: "super-midsize-jet" },
  { pattern: /falcon ?50/, newUsd: 25_000_000, cls: "midsize-jet" },
  // Cessna Citation family
  { pattern: /longitude/, newUsd: 29_000_000, cls: "super-midsize-jet" },
  { pattern: /latitude/, newUsd: 20_000_000, cls: "midsize-jet" },
  { pattern: /sovereign/, newUsd: 18_500_000, cls: "midsize-jet" },
  { pattern: /citation ?x\b|citation ?10/, newUsd: 23_000_000, cls: "super-midsize-jet" },
  { pattern: /xls|citation ?excel|560 ?xl/, newUsd: 15_000_000, cls: "midsize-jet" },
  { pattern: /cj ?4|525c/, newUsd: 11_500_000, cls: "light-jet" },
  { pattern: /cj ?3|525b/, newUsd: 9_500_000, cls: "light-jet" },
  { pattern: /cj ?2|525a/, newUsd: 7_500_000, cls: "light-jet" },
  { pattern: /citationjet|cj ?1|\b525\b/, newUsd: 5_500_000, cls: "light-jet" },
  { pattern: /citation ?m2/, newUsd: 6_000_000, cls: "light-jet" },
  { pattern: /mustang|\b510\b/, newUsd: 3_500_000, cls: "light-jet" },
  { pattern: /citation|\b560\b|\b550\b/, newUsd: 9_000_000, cls: "light-jet" },
  // Learjet
  { pattern: /learjet ?75/, newUsd: 14_000_000, cls: "light-jet" },
  { pattern: /learjet ?60/, newUsd: 13_000_000, cls: "midsize-jet" },
  { pattern: /learjet ?45/, newUsd: 10_000_000, cls: "light-jet" },
  { pattern: /learjet ?40/, newUsd: 9_000_000, cls: "light-jet" },
  { pattern: /learjet ?3[15]/, newUsd: 4_500_000, cls: "light-jet" },
  { pattern: /learjet|lear ?jet/, newUsd: 8_000_000, cls: "light-jet" },
  // Embraer
  { pattern: /phenom ?300/, newUsd: 12_000_000, cls: "light-jet" },
  { pattern: /phenom ?100/, newUsd: 5_000_000, cls: "light-jet" },
  { pattern: /praetor ?600/, newUsd: 21_000_000, cls: "super-midsize-jet" },
  { pattern: /praetor ?500|legacy ?450|emb ?545/, newUsd: 17_000_000, cls: "midsize-jet" },
  { pattern: /legacy ?6[05]0/, newUsd: 26_000_000, cls: "heavy-jet" },
  { pattern: /legacy ?500|emb ?550/, newUsd: 20_000_000, cls: "midsize-jet" },
  // Hawker / Honda
  { pattern: /hawker ?[89]\d0/, newUsd: 16_000_000, cls: "midsize-jet" },
  { pattern: /hawker ?400|beechjet/, newUsd: 7_500_000, cls: "light-jet" },
  { pattern: /hondajet|ha ?420/, newUsd: 7_000_000, cls: "light-jet" },
  // Turboprops
  { pattern: /king ?air ?350|b300/, newUsd: 8_500_000, cls: "turboprop" },
  { pattern: /king ?air ?2[05]0|b200|200gt/, newUsd: 6_500_000, cls: "turboprop" },
  { pattern: /king ?air ?[9c]0/, newUsd: 4_500_000, cls: "turboprop" },
  { pattern: /king ?air/, newUsd: 6_000_000, cls: "turboprop" },
  { pattern: /pc ?24/, newUsd: 11_500_000, cls: "light-jet" },
  { pattern: /pc ?12/, newUsd: 5_500_000, cls: "turboprop" },
  { pattern: /tbm ?9|tbm ?8|tbm\b/, newUsd: 4_800_000, cls: "turboprop" },
  { pattern: /m600|meridian|m500/, newUsd: 3_500_000, cls: "turboprop" },
  { pattern: /caravan|\b208\b/, newUsd: 3_000_000, cls: "turboprop" },
  { pattern: /twin ?otter/, newUsd: 7_000_000, cls: "turboprop" },
  // Pistons & personal
  { pattern: /sf ?50|vision ?jet/, newUsd: 3_300_000, cls: "light-jet" },
  { pattern: /sr ?22/, newUsd: 1_000_000, cls: "piston" },
  { pattern: /sr ?20/, newUsd: 650_000, cls: "piston" },
  { pattern: /\b182\b/, newUsd: 600_000, cls: "piston" },
  { pattern: /\b206\b/, newUsd: 750_000, cls: "piston" },
  { pattern: /\b172\b/, newUsd: 450_000, cls: "piston" },
  { pattern: /bonanza|a36|g36/, newUsd: 1_000_000, cls: "piston" },
  { pattern: /baron|\b58\b/, newUsd: 1_500_000, cls: "piston" },
  { pattern: /pa ?28|cherokee|archer|warrior/, newUsd: 500_000, cls: "piston" },
  { pattern: /pa ?46|malibu|mirage/, newUsd: 1_200_000, cls: "piston" },
  { pattern: /da ?62/, newUsd: 1_400_000, cls: "piston" },
  { pattern: /da ?40/, newUsd: 550_000, cls: "piston" },
];

// Family fallbacks when no model baseline hits — wide range, low confidence.
const MAKE_FALLBACKS: Array<{ pattern: RegExp; newUsd: number; cls: AircraftClass }> = [
  { pattern: /gulfstream|bombardier|dassault/, newUsd: 30_000_000, cls: "heavy-jet" },
  { pattern: /embraer/, newUsd: 12_000_000, cls: "midsize-jet" },
  { pattern: /pilatus/, newUsd: 5_000_000, cls: "turboprop" },
  { pattern: /cessna|piper|cirrus|beech|diamond|mooney|grumman/, newUsd: 450_000, cls: "piston" },
];

// Depreciation: value = newUsd * max(floor, e^(-rate * age)).
const CURVES: Record<AircraftClass, { rate: number; floor: number }> = {
  "heavy-jet": { rate: 0.075, floor: 0.14 },
  "super-midsize-jet": { rate: 0.075, floor: 0.15 },
  "midsize-jet": { rate: 0.08, floor: 0.16 },
  "light-jet": { rate: 0.08, floor: 0.16 },
  turboprop: { rate: 0.055, floor: 0.22 },
  piston: { rate: 0.04, floor: 0.3 },
  unknown: { rate: 0.07, floor: 0.18 },
};

function modelBaseline(make: string | null | undefined, model: string | null | undefined) {
  const combined = `${normalizeType(make)} ${normalizeType(identifyModel(make, model).name)}`;
  return BASELINES.find(entry => entry.pattern.test(combined));
}

export function baselineFor(
  make: string | null | undefined,
  model: string | null | undefined,
): { newUsd: number; cls: AircraftClass; exact: boolean } {
  const b = modelBaseline(make, model);
  if (b) return { newUsd: b.newUsd, cls: b.cls, exact: true };
  const combined = `${normalizeType(make)} ${normalizeType(model)}`;
  for (const f of MAKE_FALLBACKS) {
    if (f.pattern.test(combined)) return { newUsd: f.newUsd, cls: f.cls, exact: false };
  }
  return { newUsd: 2_000_000, cls: "unknown", exact: false };
}

function retention(cls: AircraftClass, age: number): number {
  const curve = CURVES[cls];
  return Math.max(curve.floor, Math.exp(-curve.rate * Math.max(0, age)));
}

/** Known variants must not pool comps merely because they share a price curve. */
export function sameType(
  a: { make: string | null | undefined; model: string | null | undefined },
  b: { make: string | null | undefined; model: string | null | undefined },
): boolean {
  const left = identifyModel(a.make, a.model).profile;
  const right = identifyModel(b.make, b.model).profile;
  if (left || right) return !!left && left === right;
  return !!a.make && !!a.model && normalizeType(a.make) === normalizeType(b.make)
    && normalizeType(a.model) === normalizeType(b.model);
}

const ASKING_HAIRCUT = 0.94; // asking prices close ~6% below ask on average
const RECENCY_HALF_LIFE_DAYS = 270; // a comp loses half its weight in ~9 months

export function appraise(opts: {
  make: string | null | undefined;
  model: string | null | undefined;
  yearMfr: number | null | undefined;
  comps?: MarketComp[];
  now?: Date; // injectable for tests
}): Appraisal {
  const basis: string[] = [];
  const now = opts.now ?? new Date();
  const { newUsd, cls, exact } = baselineFor(opts.make, opts.model);
  const subjectYear = opts.yearMfr ?? now.getUTCFullYear();
  const subjectAge = Math.max(0, now.getUTCFullYear() - subjectYear);

  // ---- Layer 1: comps-driven market value ----
  const usable = (opts.comps ?? []).filter(
    (c) =>
      c.priceUsd > 0 &&
      sameType(opts, c) &&
      // Only market observations from the last 3 years are comps at all.
      c.observedAt <= now && now.getTime() - c.observedAt.getTime() < 3 * 365.25 * 86400_000,
  );

  let compValue: number | null = null;
  if (usable.length > 0) {
    let weightedSum = 0;
    let weightTotal = 0;
    for (const c of usable) {
      // Age-adjust the comp's price to the subject's age on the class curve.
      const compAge = Math.max(0, c.observedAt.getUTCFullYear() - (c.yearMfr ?? subjectYear));
      const adjusted =
        c.priceUsd *
        (c.priceType === "asking" ? ASKING_HAIRCUT : 1) *
        (retention(cls, subjectAge) / retention(cls, compAge));
      // Weight: recency decay × price-type quality × year proximity.
      const daysOld = (now.getTime() - c.observedAt.getTime()) / 86400_000;
      const recency = Math.pow(0.5, daysOld / RECENCY_HALF_LIFE_DAYS);
      const quality = c.priceType === "sold" ? 1 : 0.7;
      const yearGap = Math.abs((c.yearMfr ?? subjectYear) - subjectYear);
      const proximity = 1 / (1 + yearGap / 6);
      const w = recency * quality * proximity;
      weightedSum += adjusted * w;
      weightTotal += w;
    }
    compValue = weightedSum / weightTotal;
    const soldCount = usable.filter((c) => c.priceType === "sold").length;
    basis.push(
      `${usable.length} market comp${usable.length === 1 ? "" : "s"} (${soldCount} sold, ${usable.length - soldCount} asking) — age-adjusted, recency-weighted`,
    );
  }

  // ---- Layer 2: baseline depreciation curve ----
  const curveValue = newUsd * retention(cls, subjectAge);
  basis.push(
    exact
      ? `Type baseline $${(newUsd / 1e6).toFixed(1)}M new × ${(retention(cls, subjectAge) * 100).toFixed(0)}% retention at ${subjectAge} yr (${cls} curve)`
      : `No model baseline — ${cls} class default curve`,
  );

  // Blend: comps dominate as their evidence strengthens (up to 85%).
  let mid: number;
  if (compValue != null) {
    const compShare = Math.min(0.85, 0.55 + 0.1 * Math.min(usable.length - 1, 3));
    mid = compValue * compShare + curveValue * (1 - compShare);
    basis.push(
      `Market data weighted ${Math.round(compShare * 100)}% vs curve ${Math.round((1 - compShare) * 100)}%`,
    );
  } else {
    mid = curveValue;
  }

  const soldComps = usable.filter((c) => c.priceType === "sold").length;
  const spread =
    soldComps >= 2 ? 0.06 : usable.length >= 3 ? 0.08 : usable.length >= 1 ? 0.1 : exact ? 0.15 : 0.28;
  const confidence: Appraisal["confidence"] =
    soldComps >= 2 || usable.length >= 3
      ? "high"
      : usable.length >= 1 || exact
        ? "medium"
        : "low";

  mid = Math.round(mid);
  return {
    low: Math.round(mid * (1 - spread)),
    mid,
    high: Math.round(mid * (1 + spread)),
    cls,
    confidence,
    basis,
    compCount: usable.length,
  };
}

export function aircraftEstimate(aircraft: Pick<MarketComp, "make" | "model" | "yearMfr">, comps: MarketComp[], now = new Date()) {
  const { make, model, yearMfr } = aircraft;
  if (!make || !model || !yearMfr || yearMfr < 1903 || yearMfr > now.getUTCFullYear()) return null;
  if (!baselineFor(make, model).exact) return null;
  return appraise({ make, model, yearMfr, comps, now });
}

export function estimateBasis(count: number) {
  return count ? `Estimate · ${count} comparable${count === 1 ? "" : "s"}` : "Model-only estimate";
}

export async function fetchCompsForType(
  make: string | null | undefined,
  model: string | null | undefined,
  organizationId: string,
): Promise<MarketComp[]> {
  if (!normalizeType(make) && !normalizeType(model)) return [];
  const subject = { make: make ?? null, model: model ?? null };

  return (await marketEvidence(organizationId)).filter((c) => sameType(subject, c));
}

const fixtureSources = ["sample", "demo", "synthetic", "fictional", "test"];

export function isFixtureSource(source: string) {
  return fixtureSources.includes(source.trim().toLowerCase());
}

export function workspaceComparables(organizationId: string) {
  const c = schema.marketComps;
  return and(
    eq(c.organizationId, organizationId),
    dataMode() === "sample" ? undefined : notInArray(sql`lower(trim(${c.source}))`, fixtureSources),
  );
}

export async function marketEvidence(organizationId: string): Promise<MarketComp[]> {
  const cutoff = new Date(Date.now() - 3 * 365.25 * 86400_000);

  const imported = await db
    .select({
      make: schema.marketComps.make,
      model: schema.marketComps.model,
      yearMfr: schema.marketComps.yearMfr,
      priceUsd: schema.marketComps.priceUsd,
      priceType: schema.marketComps.priceType,
      observedAt: schema.marketComps.observedAt,
    })
    .from(schema.marketComps)
    .where(
      and(
        workspaceComparables(organizationId),
        gte(schema.marketComps.observedAt, cutoff),
      ),
    )
    .orderBy(desc(schema.marketComps.observedAt));

  const ownListings = await db
    .select({
      make: schema.faaAircraftRef.make,
      model: schema.faaAircraftRef.model,
      yearMfr: schema.faaRegistrations.yearMfr,
      serial: schema.faaRegistrations.serialNumber,
      priceUsd: schema.listings.askingUsd,
      observedAt: schema.listings.askConfirmedAt,
      updatedAt: schema.listings.updatedAt,
    })
    .from(schema.listings)
    .innerJoin(
      schema.faaRegistrations,
      eq(schema.faaRegistrations.nNumber, schema.listings.nNumber),
    )
    .innerJoin(
      schema.faaAircraftRef,
      eq(schema.faaAircraftRef.code, schema.faaRegistrations.mfrMdlCode),
    )
    .where(
      and(
        eq(schema.listings.organizationId, organizationId),
        eq(schema.listings.status, "active"),
        eq(schema.listings.kind, "sale"),
      ),
    );

  return [
    ...imported,
    ...ownListings
      .filter((l): l is typeof l & { priceUsd: number } => l.priceUsd != null && l.priceUsd > 0)
      .map((l) => ({
        make: l.make,
        model: identifyModel(l.make, l.model, l.serial).name,
        yearMfr: l.yearMfr,
        priceUsd: l.priceUsd,
        priceType: "asking",
        observedAt: l.observedAt ?? l.updatedAt,
      })),
  ];
}
