/**
 * Flight activity sync — run on a schedule (e.g. every 30 min) to build
 * utilization history for watched aircraft.
 *
 * Usage: npm run sync:flights
 * Requires AETHER_DATA_MODE=opensky and written usage permission.
 * OPENSKY_CLIENT_ID + OPENSKY_CLIENT_SECRET enable history backfill.
 *
 * Stop the Next.js dev server first — PGlite is single-process.
 */
import { existsSync } from "node:fs";
import { requireOpenSky } from "../src/lib/data-mode";

if (process.env.NODE_ENV !== "production" && existsSync(".env.local")) process.loadEnvFile(".env.local");
requireOpenSky();

import("../src/lib/flight-sync")
  .then(({ syncFlights }) => syncFlights())
  .then((r) => {
    if (r.historyErrors) {
      console.error(`Live observations saved; ${r.historyErrors} history requests failed. Check OpenSky access and quota.`);
      process.exit(1);
    }
    console.log(
      `Sync ok: ${r.skySeen} aircraft in the sky, ${r.registryMatched} matched the FAA registry + ${r.worldMatched} worldwide (${r.sessionsOpened} new sessions, ${r.sessionsExtended} extended), ${r.historyFlights} history flights (history ${r.historyEnabled ? "on" : "off — add OpenSky creds to .env.local"}).`,
    );
    process.exit(0);
  })
  .catch((err) => {
    console.error("Flight sync failed. Check feed history.", err instanceof Error ? err.name : "");
    process.exit(1);
  });
