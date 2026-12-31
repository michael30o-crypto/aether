import { describe, expect, it } from "vitest";
import { aircraftEstimate, appraise, baselineFor, sameType, type MarketComp } from "../valuation";

const NOW = new Date("2026-08-23T00:00:00Z");

function comp(partial: Partial<MarketComp> & { priceUsd: number }): MarketComp {
  return {
    make: "GULFSTREAM",
    model: "G550",
    yearMfr: 2014,
    priceType: "sold",
    observedAt: new Date("2026-06-01"),
    ...partial,
  };
}

describe("baselineFor", () => {
  it("resolves known types to their class", () => {
    expect(baselineFor("GULFSTREAM", "G550").cls).toBe("heavy-jet");
    expect(baselineFor("CESSNA", "172S").cls).toBe("piston");
    expect(baselineFor("BEECH", "KING AIR 350").cls).toBe("turboprop");
  });

  it("groups the same type across naming variants", () => {
    expect(
      sameType({ make: "GULFSTREAM AEROSPACE", model: "G550" }, { make: "GULFSTREAM", model: "G-550" }),
    ).toBe(true);
    expect(sameType({ make: "GULFSTREAM", model: "G550" }, { make: "CESSNA", model: "172" })).toBe(false);
  });

  it("does not mix aircraft families just because their baseline prices coincide", () => {
    expect(
      sameType({ make: "Gulfstream", model: "G600" }, { make: "Bombardier", model: "Global 6000" }),
    ).toBe(false);
  });

  it("distinguishes G650ER evidence from G650 and never prices an unknown type or missing year as new", () => {
    const subject = { make: "Gulfstream Aerospace Corp", model: "GVI (G650ER)", yearMfr: 2018 };
    const comparables = [
      comp({ model: "G650", priceUsd: 30_000_000 }),
      comp({ model: "G-650 ER", priceUsd: 50_000_000 }),
    ];
    expect(aircraftEstimate(subject, comparables, NOW)?.compCount).toBe(1);
    expect(aircraftEstimate({ ...subject, yearMfr: null }, comparables, NOW)).toBeNull();
    expect(aircraftEstimate({ ...subject, model: "ZZZ-1" }, comparables, NOW)).toBeNull();
    expect(baselineFor("Gulfstream", "GVII-G600")).toEqual(baselineFor("Gulfstream", "G600"));
  });
});

describe("appraise — curve fallback (no market data)", () => {
  it("values a newer aircraft above an older one in the same class", () => {
    const older = appraise({ make: "GULFSTREAM", model: "G550", yearMfr: 2008, now: NOW });
    const newer = appraise({ make: "GULFSTREAM", model: "G550", yearMfr: 2022, now: NOW });

    expect(newer.mid).toBeGreaterThan(older.mid);
    expect(newer.mid).toBeGreaterThan(20_000_000);
    expect(older.mid).toBeGreaterThan(10_000_000);
  });

  it("keeps small aircraft in a realistic lower range", () => {
    const v = appraise({ make: "CESSNA", model: "172", yearMfr: 1975, now: NOW });
    expect(v.mid).toBeGreaterThan(0);
    expect(v.mid).toBeLessThan(2_000_000);
  });

  it("reports medium confidence and states the curve basis", () => {
    const v = appraise({ make: "GULFSTREAM", model: "G550", yearMfr: 2014, now: NOW });
    expect(v.confidence).toBe("medium");
    expect(v.compCount).toBe(0);
    expect(v.basis.join(" ")).toContain("Type baseline");
  });

  it("uses low confidence for unknown types", () => {
    const v = appraise({ make: "OBSCUREPLANE", model: "ZZ9", yearMfr: 2010, now: NOW });
    expect(v.confidence).toBe("low");
    expect(v.high - v.low).toBeGreaterThan(v.mid * 0.4); // wide range
  });
});

describe("appraise — real market comps", () => {
  it("pulls the estimate toward observed sold prices", () => {
    const curveOnly = appraise({ make: "GULFSTREAM", model: "G550", yearMfr: 2014, now: NOW });
    const withComps = appraise({
      make: "GULFSTREAM",
      model: "G550",
      yearMfr: 2014,
      now: NOW,
      comps: [
        comp({ priceUsd: 15_000_000, yearMfr: 2014 }),
        comp({ priceUsd: 15_500_000, yearMfr: 2013 }),
        comp({ priceUsd: 14_800_000, yearMfr: 2015 }),
      ],
    });

    // Comps around $15M must dominate over the pure curve value.
    expect(Math.abs(withComps.mid - 15_100_000)).toBeLessThan(Math.abs(curveOnly.mid - 15_100_000));
    expect(withComps.confidence).toBe("high");
    expect(withComps.compCount).toBe(3);
  });

  it("ignores comps of a different type", () => {
    const v = appraise({
      make: "GULFSTREAM",
      model: "G550",
      yearMfr: 2014,
      now: NOW,
      comps: [comp({ make: "CESSNA", model: "172", priceUsd: 300_000 })],
    });
    expect(v.compCount).toBe(0);
  });

  it("ignores stale comps older than 3 years", () => {
    const v = appraise({
      make: "GULFSTREAM",
      model: "G550",
      yearMfr: 2014,
      now: NOW,
      comps: [comp({ priceUsd: 15_000_000, observedAt: new Date("2021-01-01") })],
    });
    expect(v.compCount).toBe(0);
  });

  it("haircuts asking prices below sold prices", () => {
    const sold = appraise({
      make: "GULFSTREAM",
      model: "G550",
      yearMfr: 2014,
      now: NOW,
      comps: [comp({ priceUsd: 15_000_000, priceType: "sold" })],
    });
    const asking = appraise({
      make: "GULFSTREAM",
      model: "G550",
      yearMfr: 2014,
      now: NOW,
      comps: [comp({ priceUsd: 15_000_000, priceType: "asking" })],
    });
    expect(asking.mid).toBeLessThan(sold.mid);
  });

  it("tightens the range as sold evidence accumulates", () => {
    const one = appraise({
      make: "GULFSTREAM",
      model: "G550",
      yearMfr: 2014,
      now: NOW,
      comps: [comp({ priceUsd: 15_000_000 })],
    });
    const three = appraise({
      make: "GULFSTREAM",
      model: "G550",
      yearMfr: 2014,
      now: NOW,
      comps: [comp({ priceUsd: 15_000_000 }), comp({ priceUsd: 15_200_000 }), comp({ priceUsd: 14_900_000 })],
    });
    expect(three.high - three.low).toBeLessThan(one.high - one.low);
  });
});
