import {
  pgTable,
  text,
  uuid,
  integer,
  doublePrecision,
  bigint,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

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
  // scrypt hash "salt:hex" — empty string means the account can't log in yet.
  passwordHash: text("password_hash").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(), // SHA-256 digest, never the cookie itself
  createdAt: timestamp("created_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at").notNull(),
});

export const actionLimits = pgTable("action_limits", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
}, (t) => [index("limits_reset_idx").on(t.resetAt)]);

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
    // Source of the original record, not verification of beneficial ownership.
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
  (t) => [
    index("deals_org_idx").on(t.organizationId),
    uniqueIndex("deals_contact_unique").on(t.organizationId, t.contactId),
  ],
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
    sellerResponse: text("seller_response"),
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
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    company: text("company"),
    budgetUsd: bigint("budget_usd", { mode: "number" }),
    wantMake: text("want_make"),
    wantModel: text("want_model"),
    statePref: text("state_pref"),
    scope: text("scope").notNull().default("us"),
    countryPref: text("country_pref"),
    minRangeNm: integer("min_range_nm"),
    minPassengers: integer("min_passengers"),
    maxAgeYears: integer("max_age_years"),
    origin: text("origin"),
    destination: text("destination"),
    routeNm: integer("route_nm"),
    priceBasis: text("price_basis").notNull().default("any"),
    notes: text("notes"),
    status: text("status").notNull().default("active"), // active | paused
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("clients_org_idx").on(t.organizationId),
    index("clients_contact_idx").on(t.organizationId, t.contactId),
  ],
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
    uniqueIndex("seq_active_unique").on(t.organizationId, t.contactId, t.sequenceId)
      .where(sql`${t.status} = 'active'`),
  ],
);

// ============================================================
// REFERENCE DATA — global, shared across tenants.
// Source: FAA Civil Aircraft Registry (public, refreshed daily).
// Every row carries provenance via ingest_runs.
// ============================================================

export const airports = pgTable("airports", {
  icao: text("icao").primaryKey(),
  iata: text("iata"),
  latitude: doublePrecision("latitude").notNull(),
  longitude: doublePrecision("longitude").notNull(),
}, t => [index("airports_iata_idx").on(t.iata)]);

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
// National registers may publish no transponder address. Never synthesize one.
// ============================================================

export const worldAircraft = pgTable(
  "world_aircraft",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    icao24: text("icao24").unique(), // Mode S hex, lowercase when available
    registration: text("registration"), // e.g. G-ABCD, VP-BXX, C-FABC
    serialNumber: text("serial_number"),
    source: text("source").notNull().default("OpenSky"),
    maxPassengers: integer("max_passengers"),
    saleDate: text("sale_date"),
    saleCurrency: text("sale_currency"),
    saleCents: bigint("sale_cents", { mode: "number" }),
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
    uniqueIndex("world_source_registration").on(t.source, t.registration).where(sql`${t.icao24} is null`),
  ],
);

// ============================================================
// Flight activity signals are observations, not evidence of a sale.
// ============================================================

export const aircraftWatch = pgTable(
  "aircraft_watch",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    nNumber: text("n_number").notNull(),
    icao24: text("icao24"), // Null for registry-only watches without an ADS-B key
    label: text("label"), // e.g. "GULFSTREAM G550 · S/N 5436"
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("watch_org_idx").on(t.organizationId),
    index("watch_icao_idx").on(t.icao24),
    uniqueIndex("watch_org_icao_unique").on(t.organizationId, t.icao24),
    uniqueIndex("watch_org_registration_unique").on(t.organizationId, t.nNumber).where(sql`${t.icao24} is null`),
  ],
);

// Observed flight activity per airframe. Two sources:
//  - "opensky-live": anonymous state pings, merged into flight windows
//  - "opensky-history": backfilled flights (requires licensed access)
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
    source: text("source").notNull(), // opensky-live | opensky-history | sample
  },
  (t) => [
    index("activity_icao_idx").on(t.icao24, t.lastSeen),
    index("activity_last_seen_idx").on(t.lastSeen),
  ],
);

// First UTC day not yet checked, including airframes with no observed flights.
export const flightHistoryProgress = pgTable("flight_history_progress", {
  icao24: text("icao24").primaryKey(),
  coveredThrough: timestamp("covered_through", { withTimezone: true }).notNull(),
});

// Provenance log — what data came from where, when.
export const ingestRuns = pgTable("ingest_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  source: text("source").notNull(), // "faa-registry"
  status: text("status").notNull().default("running"), // running | ok | failed
  rowCount: integer("row_count"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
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

// ============================================================
// MODULE 11 — E-signatures. Load an LOI into the system, send a
// digital signature link to the client, and watch it come back
// signed without anyone touching a printer. Documents can attach
// to a pipeline deal; every signature request is a tokenized
// public link with view + signature tracking, like share_links.
// ============================================================

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    dealId: uuid("deal_id").references(() => deals.id),
    title: text("title").notNull(), // e.g. "LOI — 2014 G550 N126HR"
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(), // application/pdf | text/plain
    fileData: text("file_data").notNull(), // base64 — LOIs are small
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("documents_org_idx").on(t.organizationId)],
);

export const signatureRequests = pgTable(
  "signature_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    documentId: uuid("document_id")
      .notNull()
      .references(() => documents.id),
    token: text("token").notNull().unique(), // URL-safe random id
    signerName: text("signer_name").notNull(),
    signerEmail: text("signer_email"),
    message: text("message"), // broker's note shown on the signing page
    status: text("status").notNull().default("pending"), // pending | signed | revoked
    signatureData: text("signature_data"), // data-URL PNG drawn by the signer
    signedName: text("signed_name"), // typed legal name at signing
    signedAt: timestamp("signed_at"),
    signedDocumentHash: text("signed_document_hash"),
    consentVersion: text("consent_version"),
    views: integer("views").notNull().default(0),
    lastViewedAt: timestamp("last_viewed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("sig_req_org_idx").on(t.organizationId, t.status),
    index("sig_req_doc_idx").on(t.documentId),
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
    askConfirmedAt: timestamp("ask_confirmed_at", { withTimezone: true }),
    askSource: text("ask_source"),
    notes: text("notes"), // broker's private notes
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("listings_org_idx").on(t.organizationId, t.status),
    index("listings_n_idx").on(t.nNumber),
    uniqueIndex("listings_active_unique").on(t.organizationId, t.nNumber)
      .where(sql`${t.status} = 'active'`),
  ],
);

// ============================================================
// MODULE 11 — Market comps. Real market observations (sold prices
// and asking prices from Controller, JETNET/AMSTAT exports, VREF,
// broker reports) that ground the valuation engine. Each row is
// one observed price for one aircraft type at one point in time.
// ============================================================

export const marketComps = pgTable(
  "market_comps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    make: text("make").notNull(),
    model: text("model").notNull(),
    yearMfr: integer("year_mfr"),
    priceUsd: bigint("price_usd", { mode: "number" }).notNull(),
    priceType: text("price_type").notNull().default("asking"), // asking | sold
    source: text("source").notNull().default("manual"), // controller | jetnet | amstat | vref | broker-report | manual
    sourceRef: text("source_ref"), // listing URL, report ID, serial…
    totalTimeHours: integer("total_time_hours"), // airframe TT if known
    observedAt: timestamp("observed_at").notNull(), // when the price was seen/closed
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("comps_type_idx").on(t.make, t.model),
    index("comps_observed_idx").on(t.observedAt),
    index("comps_org_idx").on(t.organizationId),
  ],
);
