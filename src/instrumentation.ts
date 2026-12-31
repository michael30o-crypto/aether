import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { postgresUrl } from "./db/config";
import { dataMode } from "./lib/data-mode";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return;
  const mode = dataMode();
  if (process.env.NODE_ENV === "production") {
    postgresUrl();
    if (process.env.AETHER_SIGNUP_CODE && process.env.AETHER_SIGNUP_CODE.trim().length < 16) {
      throw new Error("Use an AETHER_SIGNUP_CODE with at least 16 characters, or leave registration closed.");
    }
    if (process.env.RESEND_API_KEY &&
        (!process.env.EMAIL_FROM || !process.env.APP_URL?.startsWith("https://") || !URL.canParse(process.env.APP_URL))) {
      throw new Error("Set EMAIL_FROM and the HTTPS APP_URL before enabling outbound email.");
    }
  }
  const { checkRegistryMode } = await import("./db");
  await checkRegistryMode();
  // A production scheduler runs sync:flights separately, never per web worker.
  if (process.env.NODE_ENV === "production" || mode !== "opensky" || process.env.SYNC_INTERVAL_MIN === "0") return;

  const g = globalThis as typeof globalThis & { altimeterScheduler?: boolean };
  if (g.altimeterScheduler) return; // survive hot reloads
  g.altimeterScheduler = true;

  const minutes = Number(process.env.SYNC_INTERVAL_MIN ?? 30);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) {
    throw new Error("SYNC_INTERVAL_MIN must be 0 (off) or 5 to 1440 minutes.");
  }
  const { syncFlights } = await import("./lib/flight-sync");

  const run = async () => {
    try {
      const r = await syncFlights();
      console.log(
        `[auto-sync] ${new Date().toISOString()} — ${r.skySeen} in sky, ${r.registryMatched} matched registry (${r.sessionsOpened} new sessions, ${r.sessionsExtended} extended)`,
      );
    } catch (error) {
      console.error("[auto-sync] failed:", error instanceof Error ? error.name : "Unknown error");
    }
  };

  setInterval(run, minutes * 60_000);
  setTimeout(run, 15_000); // first snapshot shortly after boot
  console.log(`[auto-sync] scheduled: full-sky sync every ${minutes} min`);
}
