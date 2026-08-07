/**
 * Flight activity sync — run on a schedule (e.g. every 30 min) to build
 * utilization history for watched aircraft.
 *
 * Usage: npm run sync:flights
 * Optional: OPENSKY_CLIENT_ID + OPENSKY_CLIENT_SECRET in .env.local
 * enable 30-day history backfill (free OpenSky account).
 *
 * Stop the Next.js dev server first — PGlite is single-process.
 */
try {
  process.loadEnvFile(".env.local");
} catch {
  // no .env.local — live-only sync
}

import("../src/lib/flight-sync")
  .then(({ syncFlights }) => syncFlights())
  .then((r) => {
    console.log(
      `Sync ok: ${r.skySeen} aircraft in the sky, ${r.registryMatched} matched the FAA registry + ${r.worldMatched} worldwide (${r.sessionsOpened} new sessions, ${r.sessionsExtended} extended), ${r.historyFlights} history flights (history ${r.historyEnabled ? "on" : "off — add OpenSky creds to .env.local"}).`,
    );
    process.exit(0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
