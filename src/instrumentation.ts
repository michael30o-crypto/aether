/**
 * Next.js instrumentation hook — runs once when the server boots.
 * Schedules the full-sky flight sync so radar history accumulates
 * without anyone clicking a button. PGlite is single-process, so the
 * scheduler lives INSIDE the server instead of a separate cron script.
 *
 * Interval: SYNC_INTERVAL_MIN env var, default 30 minutes.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const g = globalThis as typeof globalThis & { altimeterScheduler?: boolean };
  if (g.altimeterScheduler) return; // survive hot reloads
  g.altimeterScheduler = true;

  const minutes = Math.max(5, Number(process.env.SYNC_INTERVAL_MIN) || 30);
  const { syncFlights } = await import("./lib/flight-sync");

  const run = async () => {
    try {
      const r = await syncFlights();
      console.log(
        `[auto-sync] ${new Date().toISOString()} — ${r.skySeen} in sky, ${r.registryMatched} matched registry (${r.sessionsOpened} new sessions, ${r.sessionsExtended} extended)`,
      );
    } catch (e) {
      console.error("[auto-sync] failed:", e);
    }
  };

  setInterval(run, minutes * 60_000);
  setTimeout(run, 15_000); // first snapshot shortly after boot
  console.log(`[auto-sync] scheduled: full-sky sync every ${minutes} min`);
}
