import {
  pgTable,
  text,
  uuid,
  integer,
  bigint,
  timestamp,
  index,
} from "drizzle-orm/pg-core";

// ============================================================
// TENANT TABLES — organization_id on every row from migration #1.
// Launch single-tenant, but the schema never has to change.
// ============================================================

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull().default("member"), // owner | admin | member
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    company: text("company"),
    email: text("email"),
    phone: text("phone"),
    kind: text("kind").notNull().default("owner"), // owner | operator | broker | buyer
    // Provenance: what makes this contact "verified".
    verifiedSource: text("verified_source"), // e.g. "FAA registry"
    registryNNumber: text("registry_n_number"), // link back to faa_registrations
    street: text("street"),
    city: text("city"),
    state: text("state"),
    country: text("country"),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("contacts_org_idx").on(t.organizationId)],
);

export const deals = pgTable(
  "deals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    title: text("title").notNull(),
    aircraft: text("aircraft"),
    stage: text("stage").notNull().default("lead"), // lead | qualified | offer | diligence | closing
    valueUsd: bigint("value_usd", { mode: "number" }),
    contactId: uuid("contact_id").references(() => contacts.id),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("deals_org_idx").on(t.organizationId)],
);

// ============================================================
// MODULE 05 — Prospecting. Call outcomes + follow-ups per contact.
// The queue itself is computed live from signals; only the human
// actions (calls made, follow-ups promised) need storage.
// ============================================================

export const callLogs = pgTable(
  "call_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    outcome: text("outcome").notNull(), // connected | voicemail | no-answer | not-interested
    note: text("note"),
    followUpAt: timestamp("follow_up_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("call_logs_org_idx").on(t.organizationId),
    index("call_logs_contact_idx").on(t.contactId, t.createdAt),
  ],
);

// ============================================================
// MODULE 06 — Clients (buy-side). A buyer's want-list is matched
// live against the registry + accumulated quiet signals.
// ============================================================

export const clients = pgTable(
  "clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    company: text("company"),
    budgetUsd: bigint("budget_usd", { mode: "number" }),
    wantMake: text("want_make"),
    wantModel: text("want_model"),
    statePref: text("state_pref"),
    notes: text("notes"),
    status: text("status").notNull().default("active"), // active | paused
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("clients_org_idx").on(t.organizationId)],
);

// ============================================================
// MODULE 09 — Outreach sequences. Multi-touch plans (call/email/
// letter) with due steps that surface in the prospecting queue.
// ============================================================

export const sequences = pgTable(
  "sequences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("sequences_org_idx").on(t.organizationId)],
);

export const sequenceSteps = pgTable(
  "sequence_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sequenceId: uuid("sequence_id")
      .notNull()
      .references(() => sequences.id),
    stepNo: integer("step_no").notNull(), // 1-based
    kind: text("kind").notNull(), // call | email | letter
    daysAfter: integer("days_after").notNull().default(0), // days after previous step
    template: text("template"), // rendered with {name} {aircraft} {company}
  },
  (t) => [index("seq_steps_seq_idx").on(t.sequenceId, t.stepNo)],
);

export const sequenceEnrollments = pgTable(
  "sequence_enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    sequenceId: uuid("sequence_id")
      .notNull()
      .references(() => sequences.id),
    contactId: uuid("contact_id")
      .notNull()
      .references(() => contacts.id),
    currentStep: integer("current_step").notNull().default(1),
    nextDueAt: timestamp("next_due_at").notNull(),
    status: text("status").notNull().default("active"), // active | done | stopped
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("seq_enroll_org_idx").on(t.organizationId, t.status),
    index("seq_enroll_contact_idx").on(t.contactId),
  ],
);

// ============================================================
// REFERENCE DATA — global, shared across tenants.
// Source: FAA Civil Aircraft Registry (public, refreshed daily).
// Every row carries provenance via ingest_runs.
// ============================================================

// ACFTREF.txt — manufacturer/model code lookup
export const faaAircraftRef = pgTable(
  "faa_aircraft_ref",
  {
    code: text("code").primaryKey(), // MFR MDL CODE
    make: text("make").notNull(),
    model: text("model").notNull(),
    typeAircraft: text("type_aircraft"), // 4/5=fixed wing, 6=rotorcraft...
    typeEngine: text("type_engine"), // 4=turbojet, 5=turbofan...
    category: text("category"),
    numEngines: integer("num_engines"),
    numSeats: integer("num_seats"),
    weightClass: text("weight_class"),
    cruisingSpeed: integer("cruising_speed"),
  },
  (t) => [index("faa_ref_make_idx").on(t.make)],
);

// MASTER.txt — active registrations. Serial number is the durable key
// for an airframe; the N-number is just its current registration.
export const faaRegistrations = pgTable(
  "faa_registrations",
  {
    nNumber: text("n_number").primaryKey(),
    serialNumber: text("serial_number").notNull(),
    mfrMdlCode: text("mfr_mdl_code").notNull(),
    yearMfr: integer("year_mfr"),
    registrantType: text("registrant_type"), // 1=Individual 3=Corp 7=LLC ...
    registrantName: text("registrant_name"),
    street: text("street"),
    street2: text("street2"),
    city: text("city"),
    state: text("state"),
    zipCode: text("zip_code"),
    country: text("country"),
    lastActionDate: text("last_action_date"), // YYYYMMDD as published
    certIssueDate: text("cert_issue_date"),
    airworthinessDate: text("airworthiness_date"),
    expirationDate: text("expiration_date"),
    statusCode: text("status_code"),
    modeSCodeHex: text("mode_s_code_hex"),
  },
  (t) => [
    index("faa_reg_mfr_idx").on(t.mfrMdlCode),
    index("faa_reg_name_idx").on(t.registrantName),
    index("faa_reg_state_idx").on(t.state),
    index("faa_reg_serial_idx").on(t.serialNumber),
  ],
);

// DEREG.txt — cancelled/expired registrations. Same airframe = same serial
// number + model code, so these rows ARE the ownership history of every
// aircraft still flying today (MODULE 07).
export const faaDereg = pgTable(
  "faa_dereg",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nNumber: text("n_number").notNull(),
    serialNumber: text("serial_number").notNull(),
    mfrMdlCode: text("mfr_mdl_code").notNull(),
    yearMfr: integer("year_mfr"),
    registrantName: text("registrant_name"),
    street: text("street"),
    city: text("city"),
    state: text("state"),
    country: text("country"),
    airworthinessDate: text("air_worth_date"),
    cancelDate: text("cancel_date"), // YYYYMMDD — when this registration ended
    statusCode: text("status_code"),
    modeSCodeHex: text("mode_s_code_hex"),
  },
  (t) => [
    index("faa_dereg_serial_idx").on(t.serialNumber, t.mfrMdlCode),
    index("faa_dereg_n_idx").on(t.nNumber),
  ],
);

// ============================================================
// WORLD REGISTRY — OpenSky aircraft metadata database.
// ~500K aircraft worldwide, keyed by the same Mode S hex (icao24)
// the live radar uses. Covers every country, not just the FAA.
// ============================================================

export const worldAircraft = pgTable(
  "world_aircraft",
  {
    icao24: text("icao24").primaryKey(), // Mode S hex, lowercase
    registration: text("registration"), // e.g. G-ABCD, VP-BXX, C-FABC
    manufacturer: text("manufacturer"),
    model: text("model"),
    typecode: text("typecode"), // e.g. GLF5, A320
    operator: text("operator"),
    owner: text("owner"),
    country: text("country"), // registration country
    built: text("built"), // YYYY-MM-DD when known
    categoryDescription: text("category_description"),
  },
  (t) => [
    index("world_reg_idx").on(t.registration),
    index("world_country_idx").on(t.country),
    index("world_model_idx").on(t.model),
  ],
);

// ============================================================
// MODULE 02 — Flight activity signals.
// Watched aircraft + observed activity. Utilization drop-off is
// the #1 "owner may be ready to sell" prospecting signal.
// ============================================================

export const aircraftWatch = pgTable(
  "aircraft_watch",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    nNumber: text("n_number").notNull(),
    icao24: text("icao24").notNull(), // Mode S hex, lowercase — ADS-B key
    label: text("label"), // e.g. "GULFSTREAM G550 · S/N 5436"
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("watch_org_idx").on(t.organizationId),
    index("watch_icao_idx").on(t.icao24),
  ],
);

// Observed flight activity per airframe. Two sources:
//  - "opensky-live": anonymous state pings, merged into flight windows
//  - "opensky-history": backfilled flights (requires free OpenSky OAuth creds)
export const flightActivity = pgTable(
  "flight_activity",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    icao24: text("icao24").notNull(),
    firstSeen: timestamp("first_seen").notNull(),
    lastSeen: timestamp("last_seen").notNull(),
    callsign: text("callsign"),
    depAirport: text("dep_airport"),
    arrAirport: text("arr_airport"),
    source: text("source").notNull(), // opensky-live | opensky-history
  },
  (t) => [index("activity_icao_idx").on(t.icao24, t.lastSeen)],
);

// Provenance log — what data came from where, when.
export const ingestRuns = pgTable("ingest_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  source: text("source").notNull(), // "faa-registry"
  status: text("status").notNull().default("running"), // running | ok | failed
  rowCount: integer("row_count"),
  note: text("note"),
  startedAt: timestamp("started_at").notNull().defaultNow(),
  finishedAt: timestamp("finished_at"),
});

// ============================================================
// MODULE 10 — Client share links. A broker packages an aircraft
// into a branded, public report page and sends the link to a
// buyer. Views are counted — the broker sees if the client looked.
// ============================================================

export const shareLinks = pgTable(
  "share_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    token: text("token").notNull().unique(), // URL-safe random id
    nNumber: text("n_number").notNull(), // FAA registration (no N prefix)
    headline: text("headline"), // optional custom title
    note: text("note"), // broker's message to the client
    askingUsd: bigint("asking_usd", { mode: "number" }), // optional asking price
    views: integer("views").notNull().default(0),
    lastViewedAt: timestamp("last_viewed_at"),
    revoked: integer("revoked").notNull().default(0), // 1 = link disabled
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("share_org_idx").on(t.organizationId),
    index("share_n_idx").on(t.nNumber),
  ],
);

// The broker's inventory — aircraft they represent for sale (or are
// hunting for a buyer). Specs come from the registry by tail number;
// nothing is typed twice.
export const listings = pgTable(
  "listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    nNumber: text("n_number").notNull(), // FAA registration (no N prefix)
    kind: text("kind").notNull().default("sale"), // sale | acquisition
    status: text("status").notNull().default("active"), // active | under-contract | sold | off-market
    askingUsd: bigint("asking_usd", { mode: "number" }),
    notes: text("notes"), // broker's private notes
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("listings_org_idx").on(t.organizationId, t.status),
    index("listings_n_idx").on(t.nNumber),
  ],
);
