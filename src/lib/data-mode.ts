import { isBrowserTestDatabase } from "../db/config";

export function dataMode() {
  const mode = process.env.AETHER_DATA_MODE || "registry";
  if (mode === "registry" || mode === "opensky") return mode;
  if (mode === "sample" && process.env.AETHER_TEST_INVITE &&
      process.env.AETHER_TEST_DATABASE_URL === process.env.DATABASE_URL &&
      isBrowserTestDatabase(process.env.DATABASE_URL)) return mode;
  throw new Error("AETHER_DATA_MODE must be registry or opensky. Sample data is restricted to isolated browser tests.");
}

export function requireOpenSky() {
  if (dataMode() !== "opensky") {
    throw new Error("OpenSky is disabled. Enable it only with written permission for this use.");
  }
}

export function observationSource() {
  switch (dataMode()) {
    case "sample": return "Sample data";
    case "registry": return "Feed disabled";
    case "opensky": return "OpenSky";
  }
}
