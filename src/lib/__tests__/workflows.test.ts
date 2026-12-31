import { beforeAll, afterAll, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { checkRegistryMode, db, schema } from "@/db";
import { localDataDir, postgresUrl } from "@/db/config";
import { verifyDocument } from "../doccheck";
import { advanceEnrollment, autoAdvanceCallStep, enrollContact, stopEnrollment } from "../sequences";
import { addStarterPlays } from "../playbooks";
import { takeSlot } from "../limits";
import { makeLinkToken, activeShare, cutoff, SIGN_DAYS, SHARE_DAYS } from "../public-links";
import { submitSignature } from "@/app/sign/[token]/actions";
import { GET as originalFile } from "@/app/sign/[token]/file/route";
import { parsePrice } from "../money";
import { syncFlights } from "../flight-sync";
import { priorityMatch, matchesForClient, MATCH_PAGE_SIZE } from "../clients";
import { buildDailyBrief } from "../prospecting";
import { resolveRoute } from "../mission";
import { BRAZIL_SOURCE, registryCoverage } from "../international";
import { registries } from "../registries";
import * as session from "../session";
import { registerFiles } from "../../../scripts/registry-data";
import { refreshRegister } from "../../../scripts/national-import";
import { addWorldToWatch } from "@/app/(app)/registry/actions";
import { saveClient } from "@/app/(app)/clients/actions";
import { addComp, importComps } from "@/app/(app)/comps/actions";
import { marketEvidence } from "../valuation";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const org = crypto.randomUUID();
const other = crypto.randomUUID();

beforeAll(async () => {
  const client = globalThis.aetherLocal;
  if (!client || process.env.PGLITE_DIR !== "memory://" || process.env.DATABASE_URL)
    throw new Error("These tests require a fresh in-memory database.");
  const apply = () => migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  await apply();
  await apply();
  await db.insert(schema.organizations).values([
    { id: org, name: "A" },
    { id: other, name: "B" },
  ]);
  await db.insert(schema.faaAircraftRef).values({ code: "A1", make: "GULFSTREAM", model: "G550" });
  await db.insert(schema.faaRegistrations).values({
    nNumber: "10AA",
    serialNumber: "12345",
    mfrMdlCode: "A1",
    yearMfr: 2016,
    modeSCodeHex: "abc000",
  });
}, 30_000);

afterAll(async () => {
  await globalThis.aetherLocal?.close();
});

it("compares an offer only with the current workspace's listing", async () => {
  await db.insert(schema.listings).values({ organizationId: org, nNumber: "10AA", askingUsd: 2_500_000 });
  const text = "N10AA Gulfstream G550 asking $2,500,000";
  const mine = await verifyDocument(text, org);
  const theirs = await verifyDocument(text, other);
  expect(mine.findings.find((f) => f.label === "Asking price")?.verdict).toBe("match");
  expect(theirs.findings.find((f) => f.label === "Asking price")?.registry).toBeNull();
  const revised = await verifyDocument(
    "N10AA Gulfstream G650. Asking price: $2.5M. Replacement cost $9M.",
    org,
  );
  expect(revised.findings.find((f) => f.label === "Asking price")?.verdict).toBe("match");
  expect(revised.findings.find((f) => f.label === "Make & model")?.verdict).toBe("unverifiable");
  const unclear = await verifyDocument("N10AA Gulfstream G550 - $2.5M or $3.5M", org);
  expect(unclear.findings.find((f) => f.label === "Asking price")?.verdict).toBe("unverifiable");
});

it("isolates enrollments and advances only the step that was actually completed", async () => {
  await addStarterPlays(db, org);
  const [play] = await db.select().from(schema.sequences);
  const [person] = await db.insert(schema.contacts).values({ organizationId: org, name: "Test" }).returning();
  expect(await enrollContact(other, play.id, person.id)).toBe("invalid");
  expect(await enrollContact(org, play.id, person.id)).toBe("enrolled");
  expect(await enrollContact(org, play.id, person.id)).toBe("already");
  const [row] = await db.select().from(schema.sequenceEnrollments);
  expect(await stopEnrollment(other, row.id)).toBe(false);
  expect(await advanceEnrollment(other, row.id, 1)).toBe(false);
  await autoAdvanceCallStep(other, person.id);
  expect(await advanceEnrollment(org, row.id, 1)).toBe(true);
  expect(await advanceEnrollment(org, row.id, 1)).toBe(false);
  expect(await advanceEnrollment(org, row.id, 2)).toBe(false);
  expect(await stopEnrollment(org, row.id)).toBe(true);
});

it("resets an exhausted shared limit only after the window closes", async () => {
  const reserve = () => takeSlot("sample", "one", 2, 60);
  expect(await Promise.all([reserve(), reserve(), reserve()])).toEqual([true, true, false]);
  await db.update(schema.actionLimits).set({ resetAt: new Date(0) });
  expect(await reserve()).toBe(true);
});

it("counts only unexpired, non-revoked public reports", async () => {
  for (const [createdAt, revoked, expected] of [
    [new Date(), 0, 1],
    [new Date(), 1, 0],
    [cutoff(SHARE_DAYS), 0, 0],
  ] as const) {
    const token = makeLinkToken();
    await db
      .insert(schema.shareLinks)
      .values({ organizationId: org, nNumber: "10AA", token, createdAt, revoked });
    expect(await db.select().from(schema.shareLinks).where(activeShare(token))).toHaveLength(expected);
  }
});

it("applies expiry to the original document and signing, and records consent only once", async () => {
  const [doc] = await db
    .insert(schema.documents)
    .values({
      organizationId: org,
      fileName: "sample.txt",
      title: "Sample",
      fileData: "dGVzdA==",
      mimeType: "text/plain",
    })
    .returning();
  const token = makeLinkToken();
  const [request] = await db
    .insert(schema.signatureRequests)
    .values({
      organizationId: org,
      documentId: doc.id,
      token,
      signerName: "Test Pilot",
    })
    .returning();
  const form = new FormData();
  form.set("token", token);
  form.set("signedName", "Test Pilot");
  form.set(
    "signatureData",
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  );
  const sign = () => submitSignature({ ok: false, error: null }, form);
  const file = () => originalFile(new Request("http://localhost/"), { params: Promise.resolve({ token }) });
  expect((await sign()).ok).toBe(false);
  form.set("agree", "on");
  const results = await Promise.all([sign(), sign()]);
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  const s = schema.signatureRequests;
  const [saved] = await db.select().from(s).where(eq(s.id, request.id));
  expect(saved.signedDocumentHash).toHaveLength(64);
  expect(saved.consentVersion).toBeTruthy();
  expect(await (await file()).text()).toBe("test");
  await db
    .update(s)
    .set({ status: "pending", createdAt: cutoff(SIGN_DAYS) })
    .where(eq(s.id, request.id));
  expect((await sign()).ok).toBe(false);
  expect((await file()).status).toBe(404);
});

it("keeps flight syncing offline until enabled and excludes concurrent runs", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", fetchMock);
  try {
    vi.stubEnv("AETHER_DATA_MODE", "registry");
    await expect(syncFlights()).rejects.toThrow("OpenSky is disabled");
    vi.stubEnv("AETHER_DATA_MODE", "sample");
    await expect(syncFlights()).rejects.toThrow("isolated browser tests");
    expect(await db.select().from(schema.ingestRuns)).toHaveLength(0);
    vi.stubEnv("AETHER_DATA_MODE", "opensky");
    await db.insert(schema.ingestRuns).values({ source: "flight-sync" });
    await expect(syncFlights()).rejects.toThrow("already in progress");
    expect(fetchMock).not.toHaveBeenCalled();
    await db.update(schema.ingestRuns).set({ startedAt: new Date(0) });
    await expect(syncFlights()).rejects.toThrow("429");
    expect(
      await db.select().from(schema.ingestRuns).where(eq(schema.ingestRuns.status, "failed")),
    ).toHaveLength(2);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it("persists checked days with no observations and retries only the interrupted day", async () => {
  const icao24 = "cfa234";
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const yesterday = new Date(midnight.getTime() - 86_400_000);
  await db.insert(schema.aircraftWatch).values({ organizationId: org, icao24, nNumber: "91Q" });
  await db
    .insert(schema.flightHistoryProgress)
    .values({ icao24, coveredThrough: new Date(midnight.getTime() - 2 * 86_400_000) });
  const days: number[] = [];
  vi.stubEnv("AETHER_DATA_MODE", "opensky");
  vi.stubEnv("OPENSKY_CLIENT_ID", "test");
  vi.stubEnv("OPENSKY_CLIENT_SECRET", crypto.randomUUID());
  vi.stubGlobal("fetch", async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/token")) return Response.json({ access_token: crypto.randomUUID() });
    if (url.pathname.endsWith("/states/all")) return Response.json({ states: [["cfa234", "SAMPLE"]] });
    days.push(Number(url.searchParams.get("begin")) * 1000);
    return new Response(null, { status: days.length === 2 ? 429 : 404 });
  });
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect((await syncFlights()).historyErrors).toBe(1);
    expect(log).toHaveBeenCalledWith("[flight-sync] history backfill failed", "Error");
    const [progress] = await db.select().from(schema.flightHistoryProgress);
    expect(progress.coveredThrough).toEqual(yesterday);
    expect((await syncFlights()).historyErrors).toBe(0);
    await syncFlights();
    expect(days).toEqual([midnight.getTime() - 2 * 86_400_000, yesterday.getTime(), yesterday.getTime()]);
  } finally {
    log.mockRestore();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it("parses broker shorthand without silently changing the order of magnitude", () => {
  expect(parsePrice("$4.5M")).toBe(4_500_000);
  expect(parsePrice("8,200,000")).toBe(8_200_000);
  expect(parsePrice("900K")).toBe(900_000);
  for (const invalid of ["-200", "1,2", "1.5M USD?", "12abc", "99999999999999999"])
    expect(parsePrice(invalid)).toBeNull();
});

it("refuses former sample stores and mixed imports even when the directory is renamed", async () => {
  const log = schema.ingestRuns;
  const inserted = await db.insert(log).values([
    { source: "faa-registry", rowCount: 1, status: "ok" },
    { source: "sample-registry", rowCount: 5, status: "ok" },
  ]).returning({ id: log.id });
  try {
    await expect(checkRegistryMode()).rejects.toThrow("separate databases");
    await db.delete(log).where(eq(log.id, inserted[1].id));
    await expect(checkRegistryMode()).resolves.toEqual({ imported: true });
    vi.stubEnv("PGLITE_DIR", ".\\pgdata-sample-beta");
    expect(localDataDir).toThrow("Sample stores");
    vi.stubEnv("DATABASE_URL", "postgresql://localhost/aether_sample");
    expect(postgresUrl).toThrow("former sample database");
  } finally {
    vi.unstubAllEnvs();
    for (const row of inserted) await db.delete(log).where(eq(log.id, row.id));
  }
});

it("rejects labeled demo prices in both entry paths and excludes old ones from market evidence", async () => {
  const [workspace] = await db.insert(schema.organizations).values({ name: "Pricing" }).returning();
  const auth = vi.spyOn(session, "requireSession").mockResolvedValue({
    org: workspace, user: { id: crypto.randomUUID(), name: "Test", email: "test@example.test", role: "member" },
  });
  try {
    await db.insert(schema.marketComps).values({
      organizationId: workspace.id, make: "PILATUS", model: "PC-24", priceUsd: 1000,
      priceType: "asking", source: " Sample ", observedAt: new Date(),
    });
    const data = new FormData();
    data.set("make", "PILATUS");
    data.set("model", "PC-24");
    data.set("priceUsd", "1000");
    data.set("source", "DEMO");
    expect(await addComp(data)).toHaveProperty("error");
    data.set("lines", "PILATUS,PC-24,2020,2000,sold\nPILATUS,PC-24,2020,3000,sold,,sample\nPILATUS,PC-24,2020,4000,sold,,manual");
    const result = await importComps({ imported: 0, errors: [] }, data);
    expect(result.imported).toBe(1);
    expect(result.errors).toHaveLength(2);
    expect((await marketEvidence(workspace.id)).map((c) => c.priceUsd)).toEqual([4000]);
  } finally {
    auth.mockRestore();
  }
});

it("pairs active buyer criteria with the workspace's actual ask instead of a call or a cheap estimate", async () => {
  const [buyer] = await db
    .insert(schema.clients)
    .values({
      organizationId: org,
      name: "Example buyer",
      wantModel: "g550",
      budgetUsd: 30_000_000,
    })
    .returning();
  const [listing] = await db
    .insert(schema.listings)
    .values({
      organizationId: org,
      nNumber: "10AA",
      askingUsd: 34_000_000,
    })
    .onConflictDoUpdate({
      target: [schema.listings.organizationId, schema.listings.nNumber],
      targetWhere: sql`status = 'active'`,
      set: { askingUsd: 34_000_000 },
    })
    .returning();
  expect(await priorityMatch(org, [buyer], [])).toBeNull();
  await db.update(schema.listings).set({ askingUsd: 27_000_000 }).where(eq(schema.listings.id, listing.id));
  const match = await priorityMatch(org, [buyer], []);
  expect(match?.aircraft.nNumber).toBe("10AA");
  expect(match?.aircraft.askingUsd).toBe(27_000_000);
  expect(await matchesForClient({ ...buyer, budgetUsd: 26_999_999 })).toHaveLength(0);
  expect(await matchesForClient({ ...buyer, budgetUsd: 27_000_000 })).toHaveLength(1);
  expect(await priorityMatch(org, [{ ...buyer, status: "paused" }], [])).toBeNull();
  expect(await priorityMatch(other, [buyer], ["10AA"])).toBeNull();
  expect(await matchesForClient({ ...buyer, statePref: "NY" })).toEqual([]);
});

it("filters by budget before paging, including fits beyond hundreds of expensive aircraft", async () => {
  const [buyer] = await db
    .insert(schema.clients)
    .values({
      organizationId: other,
      name: "Sample",
      wantModel: "Falcon 8X",
      budgetUsd: 20_000_000,
    })
    .returning();
  await db.insert(schema.faaAircraftRef).values({ code: "B1", make: "DASSAULT", model: "Falcon 8X" });
  const year = new Date().getFullYear();
  await db.insert(schema.faaRegistrations).values(
    Array.from({ length: 530 }, (_, i) => ({
      nNumber: String(30000 + i),
      serialNumber: String(1000 + i),
      mfrMdlCode: "B1",
      yearMfr: i < 500 ? year : year - 20,
    })),
  );
  const first = await matchesForClient(buyer, "30529", 1);
  const second = await matchesForClient(buyer, "30529", 2);
  expect(first[0].nNumber).toBe("30529");
  expect(first.length).toBeGreaterThan(MATCH_PAGE_SIZE);
  const all = [...first.slice(0, MATCH_PAGE_SIZE), ...second];
  expect(new Set(all.map((plane) => plane.nNumber)).size).toBe(30);
  expect(all.every((plane) => plane.estimatedValue != null && plane.estimatedValue <= 20_000_000)).toBe(true);
});

it("keeps a scheduled callback out of the queue until due and supersedes it on a new call", async () => {
  const [contact] = await db
    .insert(schema.contacts)
    .values({ organizationId: other, name: "Callback" })
    .returning();
  await addStarterPlays(db, other);
  const [play] = await db.select().from(schema.sequences).where(eq(schema.sequences.organizationId, other));
  await enrollContact(other, play.id, contact.id);
  const call = { organizationId: other, contactId: contact.id, outcome: "connected" };
  await db
    .insert(schema.callLogs)
    .values({ ...call, createdAt: new Date(0), followUpAt: new Date(Date.now() + 86_400_000) });
  const planned = await buildDailyBrief(other);
  expect(planned.queue).toHaveLength(0);
  expect(planned.upcoming.map((next) => next.contactId)).toEqual([contact.id]);
  await db.insert(schema.callLogs).values({ ...call, followUpAt: new Date(Date.now() - 1_000) });
  const due = await buildDailyBrief(other);
  expect(due.upcoming).toHaveLength(0);
  expect(due.queue.map((next) => next.priority)).toEqual(["FOLLOW-UP"]);
});

it("recognizes the 8X serial boundary, screens a real route and applies matching criteria on both surfaces", async () => {
  const [scope] = await db.insert(schema.organizations).values({ name: "Mission" }).returning();
  await db.insert(schema.airports).values([
    { icao: "KTEB", iata: "TEB", latitude: 40.850101, longitude: -74.060799 },
    { icao: "EGLL", iata: "LHR", latitude: 51.470748, longitude: -0.459909 },
  ]);
  expect(await resolveRoute("TEB", "KTEB")).toHaveProperty("error");
  expect(await resolveRoute("TEB", "ZZZZ")).toHaveProperty("error");
  const route = await resolveRoute("TEB", "EGLL");
  expect(route).toMatchObject({ origin: "KTEB", destination: "EGLL", routeNm: 2994 });
  if ("error" in route) throw new Error(route.error);
  const year = new Date().getUTCFullYear();
  await db
    .insert(schema.faaAircraftRef)
    .values({ code: "F7", make: "DASSAULT AVIATION", model: "FALCON 7X" });
  await db.insert(schema.faaRegistrations).values(
    ["400", "00401", "402", "403", "404", "405", "401A"].map((serial, i) => ({
      nNumber: `${81 + i}FX`,
      serialNumber: serial,
      mfrMdlCode: "F7",
      state: "CA",
      yearMfr: i === 2 ? year - 8 : i === 3 ? null : year - 7,
      statusCode: i === 4 ? "W" : "V",
      expirationDate: i === 5 ? "20010101" : null,
    })),
  );
  const [buyer] = await db
    .insert(schema.clients)
    .values({
      name: "Route",
      organizationId: scope.id,
      wantModel: "F-8X",
      statePref: "CA",
      ...route,
      minRangeNm: 6450,
      minPassengers: 16,
      maxAgeYears: 7,
      budgetUsd: 80_000_000,
    })
    .returning();
  const chosen = await matchesForClient(buyer);
  expect(chosen.map((r) => r.nNumber)).toEqual(["82FX"]);
  expect(chosen[0]).toMatchObject({
    model: "Falcon 8X",
    rawModel: "FALCON 7X",
    askingUsd: null,
    compCount: 0,
  });
  expect(chosen[0].serialRule?.reason).toContain("M1000");
  const watched = ["81FX", "82FX", "83FX", "84FX", "85FX", "86FX", "87FX"];
  expect((await priorityMatch(scope.id, [buyer], watched))?.aircraft.nNumber).toBe("82FX");
  for (const criteria of [
    { minPassengers: 17 },
    { minRangeNm: 6451 },
    { maxAgeYears: 6 },
    { routeNm: 6451 },
  ]) {
    expect(await matchesForClient({ ...buyer, ...criteria })).toHaveLength(0);
    expect(await priorityMatch(scope.id, [{ ...buyer, ...criteria }], watched)).toBeNull();
  }
  expect(
    (await matchesForClient({ ...buyer, wantModel: null, wantMake: "Dassault" })).map((r) => r.nNumber),
  ).toEqual(["82FX"]);
  const [sale] = await db
    .insert(schema.listings)
    .values({ organizationId: scope.id, nNumber: "82FX", askingUsd: 50_000_000 })
    .returning();
  expect(await matchesForClient({ ...buyer, priceBasis: "confirmed" })).toHaveLength(0);
  await db
    .update(schema.listings)
    .set({ askConfirmedAt: new Date(), askSource: "Seller call" })
    .where(eq(schema.listings.id, sale.id));
  expect(await matchesForClient({ ...buyer, priceBasis: "confirmed" })).toHaveLength(1);
  expect(await matchesForClient({ ...buyer, organizationId: other, priceBasis: "confirmed" })).toHaveLength(
    0,
  );
  const [seller] = await db
    .insert(schema.contacts)
    .values({
      organizationId: scope.id,
      name: "Test seller",
      registryNNumber: "82FX",
    })
    .returning();
  await db.insert(schema.callLogs).values({
    organizationId: scope.id,
    contactId: seller.id,
    outcome: "not-interested",
    sellerResponse: "declined",
  });
  expect(await priorityMatch(scope.id, [buyer], watched)).toBeNull();
  expect((await matchesForClient({ ...buyer, organizationId: other }))[0].seller).toBeUndefined();
  await db.update(schema.listings).set({ status: "off-market" }).where(eq(schema.listings.id, sale.id));
  await db.insert(schema.callLogs).values({
    organizationId: scope.id,
    contactId: seller.id,
    outcome: "connected",
    sellerResponse: "open",
    createdAt: new Date(Date.now() + 1000),
  });
  expect((await priorityMatch(scope.id, [buyer], []))?.aircraft.seller?.response).toBe("open");
  expect(await priorityMatch(other, [{ ...buyer, organizationId: other }], [])).toBeNull();
});

it("matches authorized international records without inventing transponders, asks, or years", async () => {
  const [buyer] = await db
    .insert(schema.clients)
    .values({
      name: "International",
      organizationId: other,
      scope: "world",
      countryPref: "Brazil",
      wantModel: "CL350",
      minPassengers: 8,
    })
    .returning();
  const common = {
    manufacturer: "BOMBARDIER",
    model: "BD-100-1A10",
    source: BRAZIL_SOURCE,
    country: "Brazil",
    built: "2019",
  };
  await db.insert(schema.worldAircraft).values([
    {
      ...common,
      registration: "PP-ABC",
      serialNumber: "20501",
      maxPassengers: 8,
      saleCents: 100000,
      saleCurrency: "USD",
      saleDate: "2023-01-10",
    },
    { ...common, registration: "PP-BCD", serialNumber: "20500" },
    { ...common, registration: "PP-CDE", serialNumber: "20502", maxPassengers: 7 },
    { ...common, registration: "PP-DEF", serialNumber: "20503", built: null },
    { ...common, registration: "PP-EFG", serialNumber: "20504", icao24: "abc900", source: "OpenSky" },
  ]);
  const results = await matchesForClient(buyer);
  expect(results.map((r) => r.nNumber)).toEqual(["PP-ABC", "PP-DEF"]);
  expect(results[0]).toMatchObject({
    icao24: null,
    askingUsd: null,
    saleCents: 100000,
    usRegistration: false,
  });
  expect(results[1].estimatedValue).toBeNull();
  expect(await matchesForClient({ ...buyer, budgetUsd: 5000 })).toHaveLength(0);
  expect(await matchesForClient({ ...buyer, budgetUsd: 80_000_000 })).toHaveLength(1);
  expect(await matchesForClient({ ...buyer, priceBasis: "listed" })).toHaveLength(0);
  expect((await priorityMatch(other, [buyer], [], ["PP-ABC"]))?.aircraft.nNumber).toBe("PP-ABC");
  vi.stubEnv("AETHER_DATA_MODE", "opensky");
  try {
    expect((await matchesForClient(buyer)).map((r) => r.nNumber)).toContain("PP-EFG");
  } finally {
    vi.unstubAllEnvs();
  }
});

it("refreshes just one register, discards all conflicting marks and retains the prior snapshot on failure", async () => {
  const existing = { manufacturer: "Pilatus", model: "PC-24", serialNumber: "00  17" };
  await db.insert(schema.worldAircraft).values([
    { ...existing, registration: "LX-OLD", country: "Luxembourg", source: registries.lu.source },
    { ...existing, registration: "EC-A10", country: "Spain", source: registries.es.source },
  ]);
  const load = vi.spyOn(registerFiles, "lu").mockResolvedValueOnce({
    publishedAt: new Date("2026-01-01"), excluded: 0,
    rows: [
      { ...existing, registration: "LX-NEW" },
      { ...existing, registration: "LX-DUP" },
      { ...existing, registration: "lxdup", serialNumber: "0025" },
      { ...existing, registration: "VH-ABC" },
    ],
  }).mockResolvedValueOnce({ rows: [], excluded: 0, publishedAt: new Date("2026-01-02") })
    .mockResolvedValueOnce({ rows: [{ ...existing, registration: "LX-OLD" }], excluded: 0, publishedAt: new Date("2025-01-01") });
  try {
    await refreshRegister("lu");
    await expect(refreshRegister("lu")).rejects.toThrow("no usable aircraft");
    await expect(refreshRegister("lu")).rejects.toThrow("older snapshot");
    const { registers } = await registryCoverage();
    expect(registers.find((r) => r.country === "Luxembourg")).toMatchObject({ count: 1, date: "2026-01-01" });
    const w = schema.worldAircraft;
    const rows = await db.select().from(w).where(eq(w.model, "PC-24")).orderBy(w.registration);
    expect(rows.map((r) => r.registration)).toEqual(["EC-A10", "LX-NEW"]);
    expect(rows[1]).toMatchObject({ serialNumber: "00  17", built: null, icao24: null, owner: null, saleCents: null });
  } finally {
    load.mockRestore();
  }
});

it("keeps European buyer results, focused watches and priorities consistent across data modes", async () => {
  const aircraft = { manufacturer: "Gulfstream", model: "GVIII-G700 (G700)" };
  await db.insert(schema.worldAircraft).values([
    { ...aircraft, registration: "EC-B10", source: registries.es.source, country: "Spain", built: "2025" },
    { ...aircraft, registration: "LX-BBB", source: registries.lu.source, country: "Luxembourg" },
    { ...aircraft, registration: "VH-B10", source: registries.au.source, country: "Australia", built: "2025" },
    { ...aircraft, registration: "lxbbb", source: "OpenSky", country: "Luxembourg", icao24: "4d0010" },
    { ...aircraft, registration: "EC-B11", source: "OpenSky", country: "Spain", icao24: "340011" },
  ]);
  const auth = vi.spyOn(session, "requireSession").mockResolvedValue({
    org: { id: other, name: "B" }, user: { id: crypto.randomUUID(), name: "Test", email: "test@example.test", role: "member" },
  });
  try {
    const form = new FormData();
    form.set("name", "European mandate");
    form.set("scope", "world");
    form.set("countryPref", "Europe");
    form.set("wantModel", "G700");
    expect(await saveClient(form)).toHaveProperty("ok");
    const [buyer] = await db.select().from(schema.clients).where(eq(schema.clients.name, "European mandate"));
    expect((await matchesForClient(buyer, "LX-BBB")).map((r) => r.nNumber)).toEqual(["LX-BBB", "EC-B10"]);
    expect((await matchesForClient({ ...buyer, countryPref: "Spain" })).map((r) => r.nNumber)).toEqual(["EC-B10"]);
    expect((await matchesForClient({ ...buyer, maxAgeYears: 20 })).map((r) => r.nNumber)).toEqual(["EC-B10"]);
    const watch = new FormData();
    watch.set("aircraftKey", "LX-BBB");
    expect(await addWorldToWatch(watch)).toEqual({ ok: "Aircraft added to watchlist." });
    expect(await addWorldToWatch(watch)).toEqual({ ok: "Already on your watchlist." });
    watch.set("aircraftKey", "340011");
    expect(await addWorldToWatch(watch)).toHaveProperty("error");
    const match = await priorityMatch(other, [buyer], [], ["LX-BBB", "VH-B10"]);
    expect(match?.aircraft).toMatchObject({ nNumber: "LX-BBB", icao24: null, estimatedValue: null });
    expect(await priorityMatch(other, [buyer], [], ["VH-B10"])).toBeNull();
    vi.stubEnv("AETHER_DATA_MODE", "opensky");
    expect((await matchesForClient(buyer)).map((r) => r.nNumber).sort()).toEqual(["EC-B10", "EC-B11", "LX-BBB"]);
  } finally {
    auth.mockRestore();
    vi.unstubAllEnvs();
  }
});
