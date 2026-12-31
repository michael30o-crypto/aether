import { sql } from "drizzle-orm";
import { checkRegistryMode, db } from "@/db";
import { dataMode } from "@/lib/data-mode";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select signed_document_hash, consent_version, clients.contact_id, covered_through,
      clients.route_nm, airports.icao, listings.ask_confirmed_at, call_logs.seller_response
      from signature_requests, clients, flight_history_progress, airports, listings, call_logs limit 0`);
    await db.execute(sql`select 1 from organizations, users, sessions, action_limits, faa_registrations, contacts, deals limit 0`);
    await db.execute(sql`select id, max_passengers, sale_cents from world_aircraft limit 0`);
    const { imported } = await checkRegistryMode();
    const headers = new Headers({ "Cache-Control": "no-store" });
    if (process.env.NODE_ENV === "development" && !process.env.DATABASE_URL && imported && dataMode() === "registry")
      headers.set("X-Aether-Preview", "registry");
    return Response.json({ status: "ready" }, { headers });
  } catch (error) {
    console.error("[health] database not ready", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ status: "unavailable" }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
