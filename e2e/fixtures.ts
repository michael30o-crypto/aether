import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { Database } from "../src/db";
import { isBrowserTestDatabase } from "../src/db/config";
import * as schema from "../src/db/schema";

export function testDatabaseUrl() {
  const url = process.env.AETHER_TEST_DATABASE_URL || "postgresql://postgres@127.0.0.1:3176/aether_e2e";
  if (!process.env.AETHER_TEST_INVITE || !isBrowserTestDatabase(url))
    throw new Error("Browser fixtures require a disposable loopback aether_e2e database.");
  return url;
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

const aircraft = [
  {
    code: "T01",
    make: "GULFSTREAM",
    model: "G550",
    numSeats: 16,
    tail: "10AA",
    serial: "10001",
    year: 2018,
    owner: "Test Air Holdings",
    state: "FL",
    city: "Miami",
    hex: "abc000",
    days: [0, 1, 3, 4, 8, 11],
  },
  {
    code: "T02",
    make: "DASSAULT",
    model: "Falcon 8X",
    numSeats: 14,
    tail: "72LX",
    serial: "10002",
    year: 2019,
    owner: "Lakeview Flight Group",
    state: "NY",
    city: "White Plains",
    hex: "abc001",
    days: [0, 2, 4, 6, 9, 10, 11, 12],
  },
  {
    code: "T03",
    make: "GULFSTREAM",
    model: "G650ER",
    numSeats: 16,
    tail: "61VR",
    serial: "10003",
    year: 2021,
    owner: "Copper Ridge Aviation",
    state: "TX",
    city: "Dallas",
    hex: "abc002",
    days: [1, 2, 5, 6, 8, 12, 13],
  },
  {
    code: "T04",
    make: "BOMBARDIER",
    model: "Challenger 350",
    numSeats: 9,
    tail: "83BV",
    serial: "10004",
    year: 2017,
    owner: "Beacon Charter",
    state: "FL",
    city: "Naples",
    hex: "abc003",
    days: [28, 31, 34],
  },
  {
    code: "T05",
    make: "CESSNA",
    model: "Citation XLS",
    numSeats: 8,
    tail: "24JC",
    serial: "10005",
    year: 2016,
    owner: "Pine Basin Aero",
    state: "CA",
    city: "Van Nuys",
    hex: "abc004",
    days: [2, 6, 8, 9],
  },
];

export async function addSampleRegistry(store: Database) {
  const [prior] = await store.select({ id: schema.ingestRuns.id }).from(schema.ingestRuns).limit(1);
  const [org] = await store.select({ id: schema.organizations.id }).from(schema.organizations).limit(1);
  if (prior || org) throw new Error("Browser fixtures require an empty test database.");
  await store.insert(schema.airports).values([
    { icao: "KTEB", iata: "TEB", latitude: 40.850101, longitude: -74.060799 },
    { icao: "EGLL", iata: "LHR", latitude: 51.470748, longitude: -0.459909 },
  ]);
  await store
    .insert(schema.faaAircraftRef)
    .values(
      aircraft.map(({ code, make, model, numSeats }) => ({
        code,
        make,
        model,
        numSeats,
        numEngines: code === "T02" ? 3 : 2,
        typeEngine: "5",
      })),
    );
  await store.insert(schema.faaRegistrations).values(
    aircraft.map((row) => ({
      nNumber: row.tail,
      serialNumber: row.serial,
      mfrMdlCode: row.code,
      yearMfr: row.year,
      registrantName: row.owner,
      state: row.state,
      city: row.city,
      modeSCodeHex: row.hex.toUpperCase(),
    })),
  );
  await store.insert(schema.worldAircraft).values({
    icao24: "4ba123",
    registration: "HB-TEST",
    model: "G550",
    manufacturer: "Gulfstream",
    country: "Switzerland",
  });
  await store.insert(schema.flightActivity).values(
    aircraft.flatMap((row) =>
      row.days.map((day) => ({
        icao24: row.hex,
        firstSeen: new Date(daysAgo(day).getTime() - 300_000),
        lastSeen: daysAgo(day),
        source: "sample",
      })),
    ),
  );
  await store.insert(schema.ingestRuns).values({
    source: "sample-registry",
    status: "ok",
    rowCount: aircraft.length,
    finishedAt: new Date(),
  });
}

export async function populateTestWorkspace(email: string) {
  const pool = new Pool({ connectionString: testDatabaseUrl(), connectionTimeoutMillis: 5000 });
  try {
    const db = drizzle(pool, { schema });
    await db.transaction(async (tx) => {
      const [fixture] = await tx.select({ id: schema.ingestRuns.id }).from(schema.ingestRuns)
        .where(eq(schema.ingestRuns.source, "sample-registry")).limit(1);
      const [user] = await tx.select({ org: schema.users.organizationId }).from(schema.users)
        .where(eq(schema.users.email, email));
      if (!fixture || !user) throw new Error("Test registry or browser workspace missing.");
      await addSampleWorkspace(tx, user.org);
    });
  } finally {
    await pool.end();
  }
}

async function addSampleWorkspace(store: Database, organizationId: string) {
  const fleet = aircraft.slice(1);
  await store.insert(schema.aircraftWatch).values(
    fleet.map((row) => ({
      organizationId,
      nNumber: row.tail,
      icao24: row.hex,
      label: `${row.make} ${row.model}`,
    })),
  );
  const owners = await store
    .insert(schema.contacts)
    .values(
      fleet.map((row) => ({
        organizationId,
        name: row.owner,
        city: row.city,
        state: row.state,
        verifiedSource: "Sample registry",
        registryNNumber: row.tail,
      })),
    )
    .returning();
  const ownerId = (tail: string) => {
    const owner = owners.find((row) => row.registryNNumber === tail);
    if (!owner) throw new Error("Sample owner was not created.");
    return owner.id;
  };
  await store.insert(schema.callLogs).values([
    {
      organizationId,
      contactId: ownerId("72LX"),
      outcome: "connected",
      note: "Confirm inspection dates before sending the spec sheet.",
      createdAt: daysAgo(3),
      followUpAt: daysAgo(1),
    },
    {
      organizationId,
      contactId: ownerId("24JC"),
      outcome: "voicemail",
      createdAt: daysAgo(1),
      followUpAt: daysAgo(-2),
    },
  ]);
  await store.insert(schema.deals).values([
    {
      organizationId,
      title: "Lakeview Flight Group",
      contactId: ownerId("72LX"),
      aircraft: "N72LX",
      stage: "offer",
      valueUsd: 28_500_000,
    },
    {
      organizationId,
      title: "Copper Ridge Aviation",
      contactId: ownerId("61VR"),
      aircraft: "N61VR",
      stage: "qualified",
      valueUsd: 42_000_000,
    },
    {
      organizationId,
      title: "Pine Basin Aero",
      contactId: ownerId("24JC"),
      aircraft: "N24JC",
      stage: "lead",
    },
  ]);
  const [buyer] = await store
    .insert(schema.contacts)
    .values({
      organizationId,
      name: "Northline acquisitions",
      company: "Northline Capital",
      kind: "buyer",
    })
    .returning({ id: schema.contacts.id });
  await store.insert(schema.clients).values([
    {
      organizationId,
      contactId: buyer.id,
      name: "Northline Capital",
      wantModel: "Falcon 8X",
      budgetUsd: 30_000_000,
      notes: "Confirm inspection schedule and seating configuration.",
    },
    { organizationId, name: "Meridian Ventures", wantModel: "G650ER", budgetUsd: 44_000_000 },
  ]);
  await store.insert(schema.listings).values({ organizationId, nNumber: "72LX", askingUsd: 28_500_000 });
  await store.insert(schema.marketComps).values([
    {
      organizationId,
      make: "DASSAULT",
      model: "Falcon 8X",
      yearMfr: 2019,
      source: "sample",
      priceType: "sold",
      priceUsd: 27_900_000,
      observedAt: daysAgo(24),
    },
    {
      organizationId,
      make: "DASSAULT",
      model: "Falcon 8X",
      yearMfr: 2020,
      source: "sample",
      priceType: "asking",
      priceUsd: 30_800_000,
      observedAt: daysAgo(12),
    },
  ]);
}
