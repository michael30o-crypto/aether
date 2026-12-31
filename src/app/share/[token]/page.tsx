import { and, desc, eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import Brand from "@/components/Brand";
import AircraftBanner from "@/components/AircraftBanner";
import { activeShare, expiresOn, SHARE_DAYS } from "@/lib/public-links";
import { usd } from "@/lib/money";
import { dataMode, observationSource } from "@/lib/data-mode";
import { identifyModel } from "@/lib/aircraft-models";
import ModelEvidence from "@/components/ModelEvidence";

export const dynamic = "force-dynamic";
export const metadata = { title: "Aircraft report" };

const ENGINE_TYPE: Record<string, string> = {
  "1": "Reciprocating",
  "2": "Turboprop",
  "3": "Turboshaft",
  "4": "Turbojet",
  "5": "Turbofan",
  "10": "Electric",
};

const AIRCRAFT_TYPE: Record<string, string> = {
  "4": "Fixed wing, single engine",
  "5": "Fixed wing, multi engine",
  "6": "Rotorcraft",
};

function fmtDate(d: string | null | undefined) {
  if (!d || d.length !== 8 || d === "00000000") return null;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
}

export default async function ClientReport({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (token.length > 64) notFound();

  const [link] = await db
    .update(schema.shareLinks)
    .set({
      views: sql`${schema.shareLinks.views} + 1`,
      lastViewedAt: new Date(),
    })
    .where(activeShare(token)).returning();
  if (!link) notFound();

  const [reg] = await db
    .select()
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, link.nNumber))
    .limit(1);
  if (!reg) notFound();

  const [ref] = await db
    .select()
    .from(schema.faaAircraftRef)
    .where(eq(schema.faaAircraftRef.code, reg.mfrMdlCode))
    .limit(1);

  const [org] = await db
    .select()
    .from(schema.organizations)
    .where(eq(schema.organizations.id, link.organizationId))
    .limit(1);

  // Prior US registrations of this airframe — title chain depth.
  const priorCount = reg.serialNumber
    ? await db
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.faaDereg)
        .where(
          and(
            eq(schema.faaDereg.serialNumber, reg.serialNumber),
            eq(schema.faaDereg.mfrMdlCode, reg.mfrMdlCode),
          ),
        )
        .then((r) => r[0]?.n ?? 0)
    : 0;

  // Utilization picture from live ADS-B accumulation.
  const icao = reg.modeSCodeHex?.trim().toLowerCase() ?? null;
  const flightStats = icao && dataMode() !== "registry"
    ? await db
        .select({
          sessions: sql<number>`count(*)::int`,
          lastSeenEpoch: sql<number | null>`extract(epoch from max(${schema.flightActivity.lastSeen}))::double precision`,
        })
        .from(schema.flightActivity)
        .where(eq(schema.flightActivity.icao24, icao))
        .then((r) => r[0])
    : null;

  const recentFlights = icao && flightStats?.sessions
    ? await db
        .select()
        .from(schema.flightActivity)
        .where(eq(schema.flightActivity.icao24, icao))
        .orderBy(desc(schema.flightActivity.lastSeen))
        .limit(5)
    : [];

  const type = identifyModel(ref?.make, ref?.model, reg.serialNumber);
  const title =
    link.headline ??
    [reg.yearMfr, ref?.make, type.name].filter(Boolean).join(" ");
  const ownerSince = fmtDate(reg.certIssueDate);
  const airworthy = fmtDate(reg.airworthinessDate);
  const lastFlown = flightStats?.lastSeenEpoch
    ? new Date(Number(flightStats.lastSeenEpoch) * 1000)
    : null;

  const specs: Array<[string, string | null]> = [
    ["Registration", `N${reg.nNumber}`],
    ["Serial number", reg.serialNumber || null],
    ["Year of manufacture", reg.yearMfr ? String(reg.yearMfr) : null],
    ["Airframe", AIRCRAFT_TYPE[ref?.typeAircraft ?? ""] ?? null],
    ["Powerplant", ENGINE_TYPE[ref?.typeEngine ?? ""] ?? null],
    ["Engines", ref?.numEngines ? String(ref.numEngines) : null],
    ["Registry model", ref?.model ?? null],
    ["Registered type seats (not passenger count)", ref?.numSeats ? String(ref.numSeats) : null],
    [
      "Cruising speed",
      ref?.cruisingSpeed ? `${ref.cruisingSpeed} kt` : null,
    ],
    ["Airworthiness date", airworthy],
    ["Registered since", ownerSince],
  ];

  return (
    <main className="public-document">
      <header className="between"><Brand /><span className="hint">Aircraft report · {link.createdAt.toISOString().slice(0, 10)}</span></header>
      <div>
        {dataMode() === "sample" && <p className="attention pad mb-4">Sample report. Aircraft, prices and activity are illustrative only.</p>}
        <AircraftBanner>
          <p className="eyebrow">Presented by {org?.name ?? "Your broker"}</p>
          <h1>N{reg.nNumber}</h1>
          <p className="model">{title}</p>
          <p>Serial {reg.serialNumber || "not recorded"}</p>
          {link.askingUsd != null && <p className="price-line">Broker-provided ask · {usd(link.askingUsd, true)}</p>}
        </AircraftBanner>
        {type.profile && <div className="mt-3"><ModelEvidence {...type} />
          <p className="hint mt-1">Model references only. Verify the specific aircraft’s configuration and range with the broker.</p>
        </div>}

        {link.note && (
          <div className="mt-6 rounded-lg border-l-2 border-acc bg-panel px-5 py-4 text-sm leading-relaxed text-ink">
            {link.note}
            <div className="mt-2 text-xs text-dim">
              — {org?.name ?? "Your broker"}
            </div>
          </div>
        )}
        {/* Specifications */}
        <div className="mt-6 rounded-lg border border-line bg-panel">
          <div className="border-b border-line px-5 py-3 text-[11px] uppercase tracking-wider text-mut">
            Aircraft specifications — {dataMode() === "sample" ? "Sample record" : "FAA registry record"}
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3">
            {specs
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="border-b border-line/40 px-5 py-3">
                  <dt className="text-[10px] uppercase tracking-wider text-dim">
                    {k}
                  </dt>
                  <dd className="mt-0.5 font-mono text-sm text-ink">{v}</dd>
                </div>
              ))}
          </dl>
        </div>

        {/* Title & registry standing */}
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <div className="rounded-lg border border-line bg-panel">
            <div className="border-b border-line px-5 py-3 text-[11px] uppercase tracking-wider text-mut">
              Registry standing
            </div>
            <div className="px-5 py-4 text-sm leading-relaxed text-ink">
              {priorCount === 0 ? (
                <>
                  No matching cancellation records in this dataset.
                </>
              ) : (
                <>
                  <span className="font-mono text-acc">{priorCount}</span>{" "}
                  prior US registration{priorCount === 1 ? "" : "s"} of this
                  airframe, traceable by serial number.
                </>
              )}
              {ownerSince && (
                <div className="mt-3 font-mono text-xs text-mut">
                  Current registration issued {ownerSince}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-line bg-panel">
            <div className="border-b border-line px-5 py-3 text-[11px] uppercase tracking-wider text-mut">
              Recorded activity · {observationSource()}
            </div>
            <div className="px-5 py-4 text-sm">
              {!flightStats?.sessions ? (
                <div className="text-dim">
                  No observations available. This does not establish how often the aircraft flies.
                </div>
              ) : (
                <>
                  <div className="mb-3 font-mono text-xs text-mut">
                    <span className="text-lg text-ink">
                      {flightStats.sessions}
                    </span>{" "}
                    observed sessions
                    {lastFlown && (
                      <>
                        {" "}
                        · last seen{" "}
                        <span className="text-ink">
                          {lastFlown.toISOString().slice(0, 10)}
                        </span>
                      </>
                    )}
                  </div>
                  <table className="w-full text-xs" aria-label="Observed sessions">
                    <thead><tr><th>Date</th><th>Callsign</th><th>Route</th></tr></thead>
                    <tbody className="font-mono">
                      {recentFlights.map((f) => (
                        <tr key={f.id} className="border-t border-line/40">
                          <td className="py-1.5 pr-3 text-mut">
                            {f.lastSeen?.toISOString().slice(0, 10) ?? "—"}
                          </td>
                          <td className="py-1.5 pr-3 text-ink">
                            {f.callsign ?? "—"}
                          </td>
                          <td className="py-1.5 text-mut">
                            {(f.depAirport ?? "?") + " → " + (f.arrAirport ?? "?")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Verification footer */}
        <div className="mt-10 border-t border-line pt-5 text-xs leading-relaxed text-dim">
          <div>
            {dataMode() === "sample" ? "These are example records." : "Registration details come from imported FAA records."} The broker supplies the message and asking price.
            Flight observations may be incomplete. Verify title, condition and availability separately.
          </div>
          <div className="mt-2 font-mono text-[10px] uppercase tracking-widest">
            This link expires {expiresOn(link.createdAt, SHARE_DAYS).toISOString().slice(0, 10)}. Views are counted.
          </div>
        </div>
      </div>
    </main>
  );
}
