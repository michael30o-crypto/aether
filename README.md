# Aether

An aviation workspace for matching buyers to aircraft, managing contacts, scheduling calls and tracking deals. The package and repository are named `altimeter`.

**Pilot scope:** the local workspace uses published registry snapshots and starts with no buyers, prices, deals or accounts of its own. Use test documents only. Estimates are not appraisals, observations are not flight hours, and registration history does not establish title. See the [broker playbook](docs/aether-playbook.html) and [release safeguards](SECURITY-REVIEW.md).

## Try it locally

Use Node.js 22.19 or later and npm. From a clean checkout in PowerShell:

```powershell
npm ci
$env:AETHER_DATA_MODE = "registry"
$env:PGLITE_DIR = ".\pgdata-registry"
$env:SYNC_INTERVAL_MIN = "0"
npm run registry:init
npm run dev -- --port 3001
```

Open [Create a workspace](http://localhost:3001/signup). Create a new owner login; there is no default password. Signup creates the workspace, owner and outreach templates only. It never creates prospects, buyers, transactions, prices or flight activity. On later starts set the same variables and run just the last command. Leave `DATABASE_URL` and `FAA_LIMIT` unset for this path, including in `.env.local`. The CLI reads the shell environment.

**Windows desktop:** after initializing the registry, run `.\scripts\open-aether.ps1 -Install` in Windows PowerShell. Double-click **Aether** to start or reuse the local registry on port 3001. It checks for a successful FAA import and refuses sample servers. It does not store your password or reset data. If it started the server, use Ctrl+C in the minimized server window to stop it. Remove and reinstall the shortcut if you move the project.

**Only one process may open an embedded directory.** Stop the app before running any CLI against it. Never copy it while open. Keep `pgdata*` and all local environment files out of Git. `npm run db:migrate:local` upgrades versioned `pgdata-registry*` directories, not legacy `pgdata` or sample stores. A process marker blocks imports: verify the writer stopped and take an offline backup before recovery. Do not delete a lock to force a second writer.

Use `npm run registry:init` for initial setup, not on every startup. It runs versioned migrations, FAA registrations and cancellations, airport coordinates and the national registers below. For refreshes run the specific import commands while offline. Each register is replaced in its own transaction; if one fails, its previous records are retained. Startup, health checks and imports reject a test registry in an operational database. Investigate the selected database and restore a clean snapshot rather than relabeling test records.

## Matching and data quality

- **Buyers** accepts a make or model, a minimum passenger count, a minimum range in nautical miles, or an airport pair. You can cap age in calendar years (zero means this year). Enter IATA or ICAO codes for airports in the local table. The effective range floor is the larger of the requested range and the great-circle distance rounded up to a whole nautical mile. No external request contains a buyer's route.
- **Buyers → International (non-US)** and **Aircraft registry → Filters** accept a country or a group of imported registers. Europe covers only the listed European countries, not all of Europe or the EU. A blank international mandate searches every enabled non-US register. Geography means registration, not current location. Open **International coverage** to check the publication date, last import and source for each register. Aircraft with no build year cannot pass an age or estimate-based budget limit. International matches do not have US listing or owner-contact actions.
- The model catalog links to published specification sources. A registered passenger limit takes precedence over a reference cabin. FAA type-seat counts are not treated as passenger limits. Unknown capabilities cannot satisfy a required filter. Advertised range and capacity are separate screens, not simultaneous guarantees, dispatch advice or a payload calculation.
- Registered and marketed types can differ. For example, [EASA A.155, note 3](https://www.easa.europa.eu/en/downloads/7288/en) associates the F8X designation with M1000 on Falcon 7X serials from 401. These are candidates requiring modification verification, not blanket 7X matches. [EASA IM.A.080](https://www.easa.europa.eu/en/downloads/7364/en) distinguishes Challenger 300 and 350 by serial. The original registry model remains visible.
- US matching excludes specified non-valid statuses and expired registrations. A dated broker confirmation needs an active sale price, seller reference and confirmation date. A price edit without confirmation or leaving the active state clears it. Historical client reports are snapshots of the shared ask: revoke them before sharing a replacement. Only broker confirmation is claimed, never independent price verification.
- Budget checks prefer active asks, then model estimates when allowed. Unknown prices do not pass a budget. A model-only estimate uses assumptions, not market transactions. A seller's recorded response can prioritize a prospect or suppress a declined opportunity; a tracking gap never establishes willingness to sell.

## Release checks

```powershell
npx playwright install chromium firefox webkit
npm audit --omit=dev --audit-level=moderate
npm run check
```

`check` runs ESLint, Next route generation, TypeScript, Vitest, a production build and Playwright. Browser tests need free loopback ports 3174 and 3175, plus 3176 for the default in-memory database. Only the browser test harness loads fixtures into its separate database, after verifying signup starts empty. Tests disable outbound mail and use an ephemeral HTTPS certificate for WebKit. No host trust store changes are needed. Windows WebKit can reject that certificate for media; the test requires a visible playback warning in that case.

The default test database is in memory behind a local PostgreSQL socket. For real PostgreSQL, supply `AETHER_TEST_DATABASE_URL` pointing to an **empty, disposable** database named `aether_e2e` on `127.0.0.1` or `localhost`. Never use a production database. The [CI workflow](.github/workflows/check.yml) also exercises the migration command before the browser server runs migrations again. Test output may contain temporary links; keep it private.

## Host an invitation-only pilot

1. Provision a separate PostgreSQL database and HTTPS origin. Use UTC, encrypted database connections with server verification, a secret manager, backups and a restricted runtime database role. Use a migration role for DDL. Do not expose `next start` directly to the internet.
2. Use a clean operational database with authorized registry imports. Never use `aether_sample`, the automated test database, or a development seed for a pilot.
3. For a fresh operational database, or later releases of a versioned database, set `DATABASE_URL` and run `npm run db:migrate` once per release before serving traffic. Run CLI commands with exported environment variables and development dependencies available. Never use schema push, rebuild or account seeds in production.
4. Configure the web process using [.env.example](.env.example). Set `AETHER_DATA_MODE` consistently. Leave `AETHER_SIGNUP_CODE` unset to close signup, or inject a private, random code of at least 16 characters. The code allows creation of **new brokerages**, not membership of an existing one. Rotate or unset it and restart once invitations are accepted. For teammates use **Team**; transfer the initial password privately and change it immediately. Changing a password revokes other sessions. Account recovery is not self-service.
5. Run `npm ci`, `npm run build`, then `npm start` with `NODE_ENV=production`. Supply `DATABASE_URL` to the running app. Terminate TLS at the ingress, preserve the original host and HTTPS scheme, set request timeouts, body-size limits and per-client rate limits. Do not cache authenticated pages, `/share`, `/sign` or files behind those links. Redact link tokens, cookies, contact details and document contents from logs.
6. Gate traffic on `GET /api/health` returning HTTP 200 and `{"status":"ready"}`. A 503 indicates a database, schema or sample-mode problem. Monitor availability, latency, errors, storage, failed imports and missed jobs. Test signup, login, removal, link revocation and recovery on the actual hosted origin before inviting anyone.

### Data and integrations

- `registry` (default): no external flight sync. `npm run ingest:faa` and `npm run ingest:dereg` refresh US records. Malformed cancellation rows are skipped and counted. Review [FAA withholding and refresh information](https://www.faa.gov/licenses_certificates/aircraft_certification/aircraft_registry/releasable_aircraft_download) and retention obligations before using real owner data. Snapshots can be incomplete or stale.
- `npm run ingest:airports` loads [OurAirports](https://ourairports.com/data/) public-domain coordinates for open small, medium and large airports with ICAO codes.
- `npm run ingest:international` refreshes the national registers below. To select countries, append codes, e.g. `npm run ingest:international -- es lu nl no`. The command stops at the first failed source. A failed, empty or older snapshot does not replace that source. Review the per-source counts and omissions in `ingest_runs`. The CLI uses development dependencies. The PDF and spreadsheet loaders check the published table layouts; inspect a changed layout before retrying.
- `npm run ingest:br` remains a Brazil-only shortcut. **Market → Transfers** uses only dated, positive, unambiguous BRL or USD filings from Brazil in the original currency. They may include nominal or partial transfers, are not live prices and are never silently used as comparables. See [ANAC field definitions](https://www.gov.br/anac/pt-br/acesso-a-informacao/dados-abertos/areas-de-atuacao/aeronaves-1/registro-aeronautico-brasileiro/5-registro-aeronautico-brasileiro).
 Use test identities only.
- `opensky`: opt in **only after obtaining written permission covering the intended use and any display to third parties**. An API account is not a license. See [OpenSky terms](https://opensky-network.org/about/terms-of-use). `npm run ingest:world` loads aircraft metadata. Run `npm run sync:flights` as one external scheduled job under `NODE_ENV=production` with `DATABASE_URL`; set the interval to fit the approved quota. Optional credentials enable history backfill. Covered UTC days persist across worker restarts. Inspect `ingest_runs` for `failed`, `partial` and stale runs. `SYNC_INTERVAL_MIN` only affects the development scheduler.
- Enter authorized prices in **Market**. Sources labeled `sample`, `demo`, `test`, `synthetic` or `fictional` cannot be added or imported as comparables. Existing prices with these source labels are excluded from the operational view and estimates. Manual entries are not independently verified. No JETNET or AMSTAT subscription, API connection or redistribution right is included. Confirm availability separately. Outreach schedules tasks and drafts, **not** automatic email campaigns.
- Reports are bearer links, expire after 30 days and can be revoked early. View counts are requests, not proof of who read a report. Test signing is off in production unless `AETHER_TEST_SIGNING=1`; links expire after seven days. It records consent, a signature image and the original document fingerprint, not verified identity, an audit certificate or a signed PDF. Documents remain in PostgreSQL after links expire. Do not use sensitive files or real contracts. Outbound test invitations require all of `RESEND_API_KEY`, `EMAIL_FROM` and HTTPS `APP_URL`.

### National register sources and permissions

Aether contains selected technical fields from the following registers. Registration punctuation is normalized and models are matched to commercial names where supported. No owner, operator, address or personal identification columns are imported from these files. Incomplete make/model records and conflicting marks are excluded. Only published Mode S addresses are used; otherwise watches use the registration. A registration is not proof of airworthiness, availability, ownership or a unique airframe across snapshots. The publishers do not endorse this application or its estimates.

| Code | Register and publisher | Basis and selection |
|---|---|---|
| `au` | [Australian Civil Aircraft Register, Civil Aviation Safety Authority](https://www.casa.gov.au/aircraft/aircraft-registration/data-files-registered-aircraft) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([CASA notice](https://www.casa.gov.au/about-us/about-website/copyright)). Full registrations without expiry or suspension. |
| `br` | [Brazil, ANAC RAB](https://www.gov.br/anac/pt-br/sistemas/rab/dados-abertos-rab) | Open data. Normal status (N), no cancellation date, serial required. |
| `co` | [Colombia, Unidad Administrativa Especial de Aeronáutica Civil – Aerocivil](https://www.datos.gov.co/Transporte/Aeronaves-registradas-en-Colombia-con-matr-cula-vi/qsim-wdzj) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Current HK/HJ marks only; excludes foreign registrations. No build year. |
| `es` | [Spain, Agencia Estatal de Seguridad Aérea (AESA)](https://www.seguridadaerea.gob.es/sites/default/files/aeronaves_inscritas.pdf) | Active registrations. [AESA reuse notice](https://www.seguridadaerea.gob.es/en/politica-de-privacidad-y-aviso-legal) and [Royal Decree 1495/2011](https://www.boe.es/buscar/doc.php?id=BOE-A-2011-17560). |
| `lu` | [Relevé luxembourgeois des immatriculations, Direction de l'Aviation Civile](https://data.public.lu/fr/datasets/releve-luxembourgeois-des-immatriculations/) | Available under the [ODC Attribution License 1.0](https://opendatacommons.org/licenses/by/1-0/). No build year. |
| `nl` | [Netherlands, Inspectie Leefomgeving en Transport](https://www.ilent.nl/documenten/lijsten/luchtvaart/databestanden/luchtvaartregister-data) | [CC0 1.0](https://data.overheid.nl/dataset/luchtvaartuigregister). Current registrations, excluding drones and deregistrations. |
| `no` | [Norwegian Aircraft Register, Luftfartstilsynet](https://data.norge.no/en/datasets/e30322e6-edef-3fe7-bbc6-8a917046d8eb/registrerte-luftfartoy-med-eiere) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Technical fields only. |

### Existing data and rollback

Do not run the baseline migration against an unversioned populated schema. Take a quiescent backup, restore it separately, compare schema and migration history and resolve duplicate active records before any conversion. For older embedded installations, prefer exporting validated records into a freshly migrated PostgreSQL database. Never promote a development seed, a damaged database or its sample accounts. Old sessions will require a new login.

Before each release take a managed snapshot or `pg_dump -Fc` backup, restore it to an empty isolated database with `pg_restore --exit-on-error --no-owner`, and compare migration history, workspace counts and representative records. Verify login and a read/write workflow on the restored copy. If rollout fails, drain traffic and stop workers. Restore the previous application artifact only if it is compatible with the schema. Otherwise restore the pre-release snapshot to a new database, reconcile intervening writes, verify it and switch the application and workers together.
