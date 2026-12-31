/**
 * Legacy broker workflow fixtures for an isolated test database.
 *
 * Uses the aircraft in the test registry, then layers on:
 *   - 14 watched aircraft with synthetic flight history shaped to produce
 *     GONE QUIET / SLOWING / ACTIVE signals
 *   - 11 contacts (owners verified against the registry + buyers + a broker)
 *   - 6 deals across every pipeline stage
 *   - ~26 call logs over 30 days with due follow-ups
 *   - 5 buy-side clients with want-lists that match real registry inventory
 *   - 4 sequence enrollments (2 due now)
 *   - 4 listings, 2 client share links
 *   - 2 e-sign requests (1 signed LOI, 1 pending)
 *
 * Idempotent-ish: refuses to run if any contacts already exist.
 */
import { dataMode } from "../src/lib/data-mode";
import { and, eq, ilike, isNotNull, desc } from "drizzle-orm";
import type { Database } from "../src/db";
import * as schema from "../src/db/schema";

const daysAgo = (d: number, h = 0) =>
  new Date(Date.now() - d * 86_400_000 - h * 3_600_000);
const token = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);
const pick = <T,>(arr: T[], i: number) => arr[i % arr.length];

const titleCase = (s: string) =>
  s
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\bLlc\b/g, "LLC")
    .replace(/\bInc\b/g, "Inc.")
    .replace(/\bCorp\b/g, "Corp.");

// Real FAA make/model patterns → friendly display names.
const JET_TYPES: { make: string; model: string; nice: string; est: number }[] = [
  { make: "%GULFSTREAM%", model: "%G550%", nice: "Gulfstream G550", est: 15_500_000 },
  { make: "%GULFSTREAM%", model: "%GIV%", nice: "Gulfstream GIV-SP", est: 4_900_000 },
  { make: "%BOMBARDIER%", model: "%BD-100%", nice: "Challenger 350", est: 18_200_000 },
  { make: "%BOMBARDIER%", model: "%CL-600%", nice: "Challenger 605", est: 12_400_000 },
  { make: "%CESSNA%", model: "%560XL%", nice: "Citation XLS", est: 6_800_000 },
  { make: "%CESSNA%", model: "%680%", nice: "Citation Sovereign", est: 8_100_000 },
  { make: "%CESSNA%", model: "%750%", nice: "Citation X", est: 5_600_000 },
  { make: "%DASSAULT%", model: "%FALCON 2000%", nice: "Falcon 2000LX", est: 8_900_000 },
  { make: "%DASSAULT%", model: "%FALCON 900%", nice: "Falcon 900EX", est: 7_400_000 },
  { make: "%EMBRAER%", model: "%505%", nice: "Phenom 300", est: 7_200_000 },
  { make: "%EMBRAER%", model: "%545%", nice: "Legacy 450", est: 11_800_000 },
  { make: "%LEARJET%", model: "%60%", nice: "Learjet 60XR", est: 3_400_000 },
  { make: "%GULFSTREAM%", model: "%G-V%", nice: "Gulfstream GV", est: 9_800_000 },
  { make: "%BOMBARDIER%", model: "%BD-700%", nice: "Global 6000", est: 24_500_000 },
];

const AIRPORTS = ["KTEB", "KPBI", "KVNY", "KDAL", "KHPN", "KSDL", "KASE", "KLAS", "KAPA", "KSJC", "KBCT", "KOPF"];

type Jet = {
  nNumber: string;
  serial: string;
  year: number | null;
  registrant: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  hex: string | null;
  make: string;
  model: string;
  nice: string;
  est: number;
  wantMake: string;
  wantModel: string;
};

async function pickJets(db: Database): Promise<Jet[]> {
  const jets: Jet[] = [];
  const seen = new Set<string>();
  for (const t of JET_TYPES) {
    const rows = await db
      .select({
        nNumber: schema.faaRegistrations.nNumber,
        serial: schema.faaRegistrations.serialNumber,
        year: schema.faaRegistrations.yearMfr,
        registrant: schema.faaRegistrations.registrantName,
        street: schema.faaRegistrations.street,
        city: schema.faaRegistrations.city,
        state: schema.faaRegistrations.state,
        hex: schema.faaRegistrations.modeSCodeHex,
        make: schema.faaAircraftRef.make,
        model: schema.faaAircraftRef.model,
      })
      .from(schema.faaRegistrations)
      .innerJoin(
        schema.faaAircraftRef,
        eq(schema.faaAircraftRef.code, schema.faaRegistrations.mfrMdlCode),
      )
      .where(
        and(
          ilike(schema.faaAircraftRef.make, t.make),
          ilike(schema.faaAircraftRef.model, t.model),
          isNotNull(schema.faaRegistrations.modeSCodeHex),
          isNotNull(schema.faaRegistrations.registrantName),
          isNotNull(schema.faaRegistrations.yearMfr),
        ),
      )
      .orderBy(desc(schema.faaRegistrations.yearMfr))
      .limit(1);
    for (const r of rows) {
      if (seen.has(r.nNumber) || !r.registrant) continue;
      seen.add(r.nNumber);
      jets.push({
        ...r,
        registrant: r.registrant,
        nice: t.nice,
        est: t.est,
        wantMake: t.make.replace(/%/g, ""),
        wantModel: t.model.replace(/%/g, ""),
      });
    }
  }
  return jets;
}

/** Synthetic flight history shaped to hit signal thresholds (quiet >45d, slowing 21–45d, active <21d). */
function flightsFor(hex: string, tail: string, lastFlightDaysAgo: number, count: number) {
  const rows = [];
  let day = lastFlightDaysAgo;
  for (let i = 0; i < count; i++) {
    const durationH = 1 + ((i * 7) % 3);
    const dep = pick(AIRPORTS, i * 3 + hex.charCodeAt(0));
    const arr = pick(AIRPORTS, i * 5 + hex.charCodeAt(1) + 1);
    rows.push({
      icao24: hex,
      firstSeen: daysAgo(day, durationH + 2),
      lastSeen: daysAgo(day, 2),
      callsign: `N${tail}`,
      depAirport: dep,
      arrAirport: arr === dep ? pick(AIRPORTS, i + 7) : arr,
      source: "sample",
    });
    day += 2 + ((i * 3) % 4); // flights every 2-5 days going back in time
  }
  return rows;
}

const SIGNATURE_SVG =
  "data:image/svg+xml;base64," +
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="120" viewBox="0 0 360 120"><path d="M22 82 C 38 24, 58 98, 84 58 S 128 28, 150 68 S 198 96, 224 54 S 278 38, 300 74 S 332 64, 344 58" fill="none" stroke="#16233a" stroke-width="3" stroke-linecap="round"/><path d="M60 96 L 310 92" stroke="#16233a" stroke-width="1" opacity="0.35"/></svg>`,
  ).toString("base64");

export async function addLegacyFixtures(db: Database) {
  if (dataMode() !== "sample") throw new Error("Demo records are only allowed in a dedicated sample database.");
  const [sample] = await db.select({id:schema.ingestRuns.id}).from(schema.ingestRuns)
    .where(eq(schema.ingestRuns.source, "sample-registry")).limit(1);
  if (!sample) throw new Error("Refusing to add demo records to a non-sample registry.");
  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("Test workspace missing.");

  const existing = await db.select().from(schema.contacts).limit(1);
  if (existing.length > 0) {
    console.log("Contacts already exist — demo data appears seeded. Aborting.");
    return;
  }

  const jets = await pickJets(db);
  if (jets.length < 8) throw new Error(`Only found ${jets.length} jets — registry data missing?`);
  console.log(`  ${jets.length} aircraft selected:`);
  for (const j of jets) console.log(`   N${j.nNumber} — ${j.year} ${j.nice} (${titleCase(j.registrant!)}, ${j.state})`);

  // ---- 1. Watch list + shaped flight history --------------------------
  // [0..4] active, [5..7] slowing, [8..11] gone quiet, [12+] no data
  console.log("Watching aircraft + writing flight history…");
  const activity: (typeof schema.flightActivity.$inferInsert)[] = [];
  for (let i = 0; i < jets.length; i++) {
    const j = jets[i];
    const hex = (j.hex ?? "").trim().toLowerCase();
    await db.insert(schema.aircraftWatch).values({
      organizationId: org.id,
      nNumber: j.nNumber,
      icao24: hex,
      label: `${j.nice.toUpperCase()} · S/N ${j.serial}`,
      createdAt: daysAgo(30 - i),
    });
    if (i <= 4) activity.push(...flightsFor(hex, j.nNumber, 1 + i * 2, 10)); // active
    else if (i <= 7) activity.push(...flightsFor(hex, j.nNumber, 24 + (i - 5) * 6, 8)); // slowing
    else if (i <= 11) activity.push(...flightsFor(hex, j.nNumber, 48 + (i - 8) * 8, 7)); // gone quiet
    // 12+ = watched, no data yet
  }
  await db.insert(schema.flightActivity).values(activity);

  // ---- 2. Contacts ----------------------------------------------------
  console.log("Creating contacts…");
  const PEOPLE = [
    { name: "Tom Whitaker", phone: "(214) 555-0147" },
    { name: "Dana Reyes", phone: "(561) 555-0132" },
    { name: "Bill Hartman", phone: "(818) 555-0119" },
    { name: "Susan Cole", phone: "(203) 555-0165" },
    { name: "Marcus Webb", phone: "(480) 555-0178" },
    { name: "Ellen Park", phone: "(305) 555-0141" },
    { name: "Ray Delgado", phone: "(702) 555-0126" },
    { name: "Carol Jennings", phone: "(415) 555-0153" },
  ];
  const owners: { id: string; name: string; jet: Jet }[] = [];
  for (let i = 0; i < Math.min(PEOPLE.length, jets.length); i++) {
    const j = jets[i];
    const p = PEOPLE[i];
    const company = titleCase(j.registrant!);
    const domain = company.split(/[^A-Za-z]/)[0].toLowerCase() || "example";
    const [row] = await db
      .insert(schema.contacts)
      .values({
        organizationId: org.id,
        name: p.name,
        company,
        email: `${p.name.toLowerCase().replace(" ", ".")}@${domain}aviation.com`,
        phone: p.phone,
        kind: i % 4 === 3 ? "operator" : "owner",
        verifiedSource: "Sample registry",
        registryNNumber: j.nNumber,
        street: j.street ? titleCase(j.street) : null,
        city: j.city ? titleCase(j.city) : null,
        state: j.state,
        country: "US",
        notes: `Principal at ${company}. Owns ${j.year} ${j.nice} (N${j.nNumber}, S/N ${j.serial}).`,
        createdAt: daysAgo(29 - i * 3),
      })
      .returning({ id: schema.contacts.id });
    owners.push({ id: row.id, name: p.name, jet: j });
  }
  const [buyer1] = await db.insert(schema.contacts).values({
    organizationId: org.id, name: "Jack Morrison", company: "Morrison Capital Partners",
    email: "jack@morrisoncp.com", phone: "(212) 555-0188", kind: "buyer",
    notes: "Repeat buyer. Closed a Citation XLS with us in 2024. Wants super-mid range next.",
    createdAt: daysAgo(26),
  }).returning({ id: schema.contacts.id });
  const [buyer2] = await db.insert(schema.contacts).values({
    organizationId: org.id, name: "Priya Anand", company: "Skyline Ventures",
    email: "priya.anand@skylinevc.com", phone: "(650) 555-0172", kind: "buyer",
    notes: "First-time buyer, board approved up to $12M. Prefers low-time airframes.",
    createdAt: daysAgo(18),
  }).returning({ id: schema.contacts.id });
  await db.insert(schema.contacts).values({
    organizationId: org.id, name: "Greg Foss", company: "Foss Aviation Brokerage",
    email: "greg@fossav.com", phone: "(316) 555-0195", kind: "broker",
    notes: "Co-broke partner in Wichita. Good on Citations.",
    createdAt: daysAgo(22),
  });

  // ---- 3. Deals across every stage ------------------------------------
  console.log("Creating deals…");
  const dealDef = [
    { o: 0, stage: "closing", pct: 1.0, created: 28, updated: 1 },
    { o: 1, stage: "diligence", pct: 0.97, created: 21, updated: 2 },
    { o: 2, stage: "offer", pct: 0.94, created: 14, updated: 3 },
    { o: 3, stage: "qualified", pct: 1.0, created: 9, updated: 4 },
    { o: 4, stage: "lead", pct: 1.0, created: 4, updated: 4 },
    { o: 5, stage: "lead", pct: 1.0, created: 2, updated: 1 },
  ];
  const dealIds: string[] = [];
  for (const d of dealDef) {
    const { jet, id } = owners[d.o];
    const [row] = await db
      .insert(schema.deals)
      .values({
        organizationId: org.id,
        title: `${jet.year} ${jet.nice} — N${jet.nNumber}`,
        aircraft: `N${jet.nNumber} · ${jet.nice} · S/N ${jet.serial}`,
        stage: d.stage,
        valueUsd: Math.round((jet.est * d.pct) / 50_000) * 50_000,
        contactId: id,
        createdAt: daysAgo(d.created),
        updatedAt: daysAgo(d.updated),
      })
      .returning({ id: schema.deals.id });
    dealIds.push(row.id);
  }

  // ---- 4. A month of call logs ----------------------------------------
  console.log("Logging a month of calls…");
  const NOTES = [
    "Long chat — using the aircraft less since the Denver office closed. Open to a valuation.",
    "Left voicemail referencing slowed activity on the tail. Will try again Thursday.",
    "Gatekeeper took a message. Best time is mornings.",
    "Connected. Not selling, but wants quarterly market updates. Good long-term contact.",
    "Discussed comps — three similar airframes moved in 60 days. He was surprised at values.",
    "Asked for the spec sheet and current asking. Sent share link after the call.",
    "Wants to wait until after Q3 board meeting. Follow up mid-September.",
    "No answer, second attempt. Switching to email touch.",
    "Talked hangar costs and the new engine program deadline — motivated to move before it.",
    "Reviewed LOI terms line by line. Pre-buy location is the only open item.",
  ];
  const outcomes = ["connected", "voicemail", "connected", "no-answer", "connected", "voicemail", "connected", "no-answer", "voicemail", "connected"];
  const allContacts = [...owners.map((o) => o.id), buyer1.id, buyer2.id];
  const calls: (typeof schema.callLogs.$inferInsert)[] = [];
  for (let i = 0; i < 24; i++) {
    calls.push({
      organizationId: org.id,
      contactId: pick(allContacts, i * 3 + 1),
      outcome: pick(outcomes, i),
      note: pick(NOTES, i),
      createdAt: daysAgo(Math.floor(i * 1.3), (i * 5) % 9),
      followUpAt: null,
    });
  }
  // Due follow-ups (surface in the call queue) + upcoming ones
  calls.push(
    { organizationId: org.id, contactId: owners[5].id, outcome: "connected", note: "Promised updated Challenger comps — send then call.", createdAt: daysAgo(4), followUpAt: daysAgo(1) },
    { organizationId: org.id, contactId: owners[6].id, outcome: "voicemail", note: "Third voicemail. Try the mobile next.", createdAt: daysAgo(3), followUpAt: daysAgo(0, 3) },
    { organizationId: org.id, contactId: buyer2.id, outcome: "connected", note: "Board approved budget. Wants three candidate tails by Friday.", createdAt: daysAgo(2), followUpAt: daysAgo(0, 1) },
    { organizationId: org.id, contactId: buyer1.id, outcome: "connected", note: "Reviewing signed LOI internally. Check in next week.", createdAt: daysAgo(1), followUpAt: daysAgo(-3) },
    { organizationId: org.id, contactId: owners[7].id, outcome: "not-interested", note: "Firm no — just renewed the management contract. Revisit next year.", createdAt: daysAgo(6), followUpAt: null },
  );
  await db.insert(schema.callLogs).values(calls);

  // ---- 5. Buy-side clients with want-lists that match real inventory --
  console.log("Creating buy-side clients…");
  const cj = (i: number) => jets[Math.min(i, jets.length - 1)];
  await db.insert(schema.clients).values([
    {
      organizationId: org.id, name: "Jack Morrison", company: "Morrison Capital Partners",
      budgetUsd: 19_000_000, wantMake: cj(2).wantMake, wantModel: cj(2).wantModel, statePref: null,
      notes: "Super-mid mission: NY–West Coast nonstop, 8 pax. Signed LOI on the Challenger.", status: "active", createdAt: daysAgo(26),
    },
    {
      organizationId: org.id, name: "Priya Anand", company: "Skyline Ventures",
      budgetUsd: 12_000_000, wantMake: cj(10).wantMake, wantModel: cj(10).wantModel, statePref: null,
      notes: "First aircraft. Low-time airframe, US-based, delivery before year end.", status: "active", createdAt: daysAgo(18),
    },
    {
      organizationId: org.id, name: "Walt Brennan", company: "Brennan Family Office",
      budgetUsd: 16_500_000, wantMake: cj(0).wantMake, wantModel: cj(0).wantModel, statePref: cj(0).state,
      notes: "Stepping up from a GIV. Wants G550 with fresh 96-month inspection.", status: "active", createdAt: daysAgo(24),
    },
    {
      organizationId: org.id, name: "Mei Tanaka", company: "Pacifica Holdings",
      budgetUsd: 7_500_000, wantMake: cj(4).wantMake, wantModel: cj(4).wantModel, statePref: null,
      notes: "Citation XLS or similar for CA regional missions. Cash buyer.", status: "active", createdAt: daysAgo(12),
    },
    {
      organizationId: org.id, name: "Doug Ferris", company: "Ferris Industrial",
      budgetUsd: 9_000_000, wantMake: cj(8).wantMake, wantModel: cj(8).wantModel, statePref: null,
      notes: "Paused — waiting on Q4 earnings before re-engaging.", status: "paused", createdAt: daysAgo(29),
    },
  ]);

  // ---- 6. Sequence enrollments ----------------------------------------
  console.log("Enrolling contacts in sequences…");
  const seqs = await db.select().from(schema.sequences).where(eq(schema.sequences.organizationId, org.id));
  const byName = (n: string) => seqs.find((s) => s.name === n);
  const quiet = byName("Quiet Owner Outreach");
  const welcome = byName("New Contact Welcome");
  const revival = byName("Deal Revival");
  const enrollments: (typeof schema.sequenceEnrollments.$inferInsert)[] = [];
  if (quiet) {
    enrollments.push(
      { organizationId: org.id, sequenceId: quiet.id, contactId: owners[Math.min(8 % owners.length, owners.length - 1)].id, currentStep: 2, nextDueAt: daysAgo(1), status: "active", createdAt: daysAgo(5), updatedAt: daysAgo(2) },
      { organizationId: org.id, sequenceId: quiet.id, contactId: owners[Math.min(6, owners.length - 1)].id, currentStep: 1, nextDueAt: daysAgo(0, 2), status: "active", createdAt: daysAgo(0, 2), updatedAt: daysAgo(0, 2) },
    );
  }
  if (welcome) {
    enrollments.push({ organizationId: org.id, sequenceId: welcome.id, contactId: buyer2.id, currentStep: 2, nextDueAt: daysAgo(-2), status: "active", createdAt: daysAgo(4), updatedAt: daysAgo(2) });
  }
  if (revival) {
    enrollments.push({ organizationId: org.id, sequenceId: revival.id, contactId: owners[3].id, currentStep: 3, nextDueAt: daysAgo(8), status: "done", createdAt: daysAgo(25), updatedAt: daysAgo(8) });
  }
  if (enrollments.length) await db.insert(schema.sequenceEnrollments).values(enrollments);

  // ---- 7. Listings ------------------------------------------------------
  console.log("Creating listings…");
  await db.insert(schema.listings).values([
    { organizationId: org.id, nNumber: owners[0].jet.nNumber, kind: "sale", status: "under-contract", askingUsd: owners[0].jet.est, notes: "Under contract with Morrison Capital. Pre-buy at Savannah, closing target end of month.", createdAt: daysAgo(28), updatedAt: daysAgo(1) },
    { organizationId: org.id, nNumber: owners[2].jet.nNumber, kind: "sale", status: "active", askingUsd: owners[2].jet.est, notes: "Exclusive. Fresh paint 2024, engines on program. Two demos flown.", createdAt: daysAgo(14), updatedAt: daysAgo(2) },
    { organizationId: org.id, nNumber: owners[4].jet.nNumber, kind: "sale", status: "active", askingUsd: owners[4].jet.est, notes: "Motivated seller — hangar lease ends Q4. Price firm for 30 days.", createdAt: daysAgo(7), updatedAt: daysAgo(1) },
    { organizationId: org.id, nNumber: jets[Math.min(10, jets.length - 1)].nNumber, kind: "acquisition", status: "active", askingUsd: null, notes: "Hunting for Skyline Ventures — low-time Phenom 300, budget $12M.", createdAt: daysAgo(10), updatedAt: daysAgo(3) },
  ]);

  // ---- 8. Client share links -------------------------------------------
  console.log("Creating share links…");
  await db.insert(schema.shareLinks).values([
    { organizationId: org.id, token: token(), nNumber: owners[2].jet.nNumber, headline: `${owners[2].jet.year} ${owners[2].jet.nice} — Exclusive Listing`, note: "Walt — spec and history as promised. Fresh inspection, engines on program. Call me after you've had a look.", askingUsd: owners[2].jet.est, views: 6, lastViewedAt: daysAgo(1, 4), createdAt: daysAgo(9) },
    { organizationId: org.id, token: token(), nNumber: owners[4].jet.nNumber, headline: `${owners[4].jet.year} ${owners[4].jet.nice} — Off-Market Opportunity`, note: "Mei — this one isn't public yet. Seller is motivated, timing works for a year-end delivery.", askingUsd: owners[4].jet.est, views: 3, lastViewedAt: daysAgo(3), createdAt: daysAgo(6) },
  ]);

  // ---- 9. E-sign: one signed LOI, one pending --------------------------
  console.log("Creating e-sign documents…");
  const loiText = (jet: Jet, buyerName: string, buyerCo: string, price: number) =>
    `LETTER OF INTENT

Date: ${daysAgo(6).toISOString().slice(0, 10)}
Re: Purchase of ${jet.year} ${jet.nice}, Registration N${jet.nNumber}, Serial Number ${jet.serial}

Buyer: ${buyerName}, ${buyerCo}
Seller: ${titleCase(jet.registrant!)}

1. Purchase Price: USD $${price.toLocaleString()} subject to pre-purchase inspection.
2. Deposit: $250,000 refundable deposit to escrow within 3 business days.
3. Pre-Buy Inspection: at a mutually agreed authorized service center.
4. Delivery Condition: airworthy, all systems functional, no damage history.
5. Closing: within 15 business days of inspection completion.
6. Exclusivity: seller agrees to remove the aircraft from market for 30 days.

This LOI is non-binding except for the exclusivity and deposit provisions.

Agreed and accepted:` + "\n\n_________________________\n";

  const g = owners[1].jet; // diligence deal aircraft
  const [doc1] = await db.insert(schema.documents).values({
    organizationId: org.id, dealId: dealIds[1],
    title: `LOI — ${g.year} ${g.nice} N${g.nNumber}`,
    fileName: `LOI-N${g.nNumber}.txt`, mimeType: "text/plain",
    fileData: Buffer.from(loiText(g, "Jack Morrison", "Morrison Capital Partners", Math.round((g.est * 0.97) / 50_000) * 50_000)).toString("base64"),
    createdAt: daysAgo(6),
  }).returning({ id: schema.documents.id });
  await db.insert(schema.signatureRequests).values({
    organizationId: org.id, documentId: doc1.id, token: token(),
    signerName: "Jack Morrison", signerEmail: "jack@morrisoncp.com",
    message: "Jack — terms exactly as we discussed Tuesday. Exclusivity clock starts on signature.",
    status: "signed", signatureData: SIGNATURE_SVG, signedName: "Jonathan R. Morrison",
    signedAt: daysAgo(4, 3), views: 5, lastViewedAt: daysAgo(4, 3), createdAt: daysAgo(6),
  });

  const o = owners[2].jet; // offer-stage aircraft
  const [doc2] = await db.insert(schema.documents).values({
    organizationId: org.id, dealId: dealIds[2],
    title: `LOI — ${o.year} ${o.nice} N${o.nNumber}`,
    fileName: `LOI-N${o.nNumber}.txt`, mimeType: "text/plain",
    fileData: Buffer.from(loiText(o, "Walt Brennan", "Brennan Family Office", Math.round((o.est * 0.94) / 50_000) * 50_000)).toString("base64"),
    createdAt: daysAgo(2),
  }).returning({ id: schema.documents.id });
  await db.insert(schema.signatureRequests).values({
    organizationId: org.id, documentId: doc2.id, token: token(),
    signerName: "Walt Brennan", signerEmail: "walt@brennanfo.com",
    message: "Walt — LOI reflecting our offer at asking less pre-buy contingency. Valid through the 30th.",
    status: "pending", views: 2, lastViewedAt: daysAgo(1, 2), createdAt: daysAgo(2),
  });

  console.log("\nDemo data seeded ✔");
  console.log(`  ${jets.length} watched aircraft (5 active / 3 slowing / 4 gone quiet)`);
  console.log(`  ${owners.length + 3} contacts, 6 deals, ${calls.length} calls, 5 clients`);
  console.log("  4 sequence enrollments, 4 listings, 2 share links, 2 e-sign requests (1 signed)");
}

