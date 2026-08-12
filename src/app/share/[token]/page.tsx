import { and, desc, eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";

export const dynamic = "force-dynamic";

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

function fmtUsd(n: number) {
  return `$${n.toLocaleString("en-US")}`;
}

export default async function ClientReport({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const [link] = await db
    .select()
    .from(schema.shareLinks)
    .where(
      and(eq(schema.shareLinks.token, token), eq(schema.shareLinks.revoked, 0)),
    )
    .limit(1);
  if (!link) notFound();

  // Count the view — the broker sees whether the client opened it.
  await db
    .update(schema.shareLinks)
    .set({
      views: sql`${schema.shareLinks.views} + 1`,
      lastViewedAt: new Date(),
    })
    .where(eq(schema.shareLinks.id, link.id));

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

  const [org] = await db.select().from(schema.organizations).limit(1);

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
  const flightStats = icao
    ? await db
        .select({
          sessions: sql<number>`count(*)::int`,
          lastSeenEpoch: sql<number | null>`extract(epoch from max(${schema.flightActivity.lastSeen}))::double precision`,
        })
        .from(schema.flightActivity)
        .where(eq(schema.flightActivity.icao24, icao))
        .then((r) => r[0])
    : null;

  const recentFlights = icao
    ? await db
        .select()
        .from(schema.flightActivity)
        .where(eq(schema.flightActivity.icao24, icao))
        .orderBy(desc(schema.flightActivity.lastSeen))
        .limit(5)
    : [];

  const title =
    link.headline ??
    [reg.yearMfr, ref?.make, ref?.model].filter(Boolean).join(" ");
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
    ["Seats", ref?.numSeats ? String(ref.numSeats) : null],
    [
      "Cruising speed",
      ref?.cruisingSpeed ? `${ref.cruisingSpeed} kt` : null,
    ],
    ["Airworthiness date", airworthy],
    ["Registered since", ownerSince],
  ];

  return (
    <div className="min-h-screen bg-bg">
      {/* Branding bar */}
      <div className="border-b border-line bg-bg2">
        <div className="mx-auto max-w-4xl px-6 py-4 flex items-baseline justify-between">
          <div className="font-mono font-bold tracking-widest text-ink">
            <span className="text-acc">▲</span>{" "}
            {(org?.name ?? "ALTIMETER").toUpperCase()}
          </div>
          <div className="text-[11px] font-mono text-dim">
            AIRCRAFT REPORT · {new Date().toISOString().slice(0, 10)}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-6 py-10">
        {/* Hero */}
        <div className="mb-2 text-[11px] font-mono uppercase tracking-widest text-acc">
          Prepared for you by {org?.name ?? "your broker"}
        </div>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-3xl font-semibold text-ink">{title}</h1>
          <span className="font-mono text-xl text-acc">N{reg.nNumber}</span>
        </div>
        <div className="mt-1 font-mono text-xs text-dim">
          S/N {reg.serialNumber || "—"}
        </div>

        {link.askingUsd != null && (
          <div className="mt-6 inline-block rounded-lg border border-acc/40 bg-acc/5 px-5 py-3">
            <div className="text-[10px] uppercase tracking-widest text-mut">
              Asking price
            </div>
            <div className="text-2xl font-semibold text-ink">
              {fmtUsd(link.askingUsd)}
            </div>
          </div>
        )}

        {link.note && (
          <div className="mt-6 rounded-lg border-l-2 border-acc bg-panel px-5 py-4 text-sm leading-relaxed text-ink">
            {link.note}
            <div className="mt-2 text-xs text-dim">
              — {org?.name ?? "Your broker"}
            </div>
          </div>
        )}

        {/* Specifications */}
        <div className="mt-10 rounded-lg border border-line bg-panel">
          <div className="border-b border-line px-5 py-3 text-[11px] uppercase tracking-wider text-mut">
            Aircraft specifications — FAA registry record
          </div>
          <dl className="grid grid-cols-2 gap-x-8 md:grid-cols-3">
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
                  This airframe has remained{" "}
                  <span className="text-good">
                    continuously on the US registry
                  </span>{" "}
                  with no cancelled registrations on file.
                </>
              ) : (
                <>
                  Full ownership chain on file:{" "}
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
              Recent flight activity — live ADS-B
            </div>
            <div className="px-5 py-4 text-sm">
              {!flightStats?.sessions ? (
                <div className="text-dim">
                  No recent flight activity recorded in our tracking window.
                </div>
              ) : (
                <>
                  <div className="mb-3 font-mono text-xs text-mut">
                    <span className="text-lg text-ink">
                      {flightStats.sessions}
                    </span>{" "}
                    flights recorded
                    {lastFlown && (
                      <>
                        {" "}
                        · last flew{" "}
                        <span className="text-ink">
                          {lastFlown.toISOString().slice(0, 10)}
                        </span>
                      </>
                    )}
                  </div>
                  <table className="w-full text-xs">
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
            Every fact on this page is drawn from public primary sources: the
            FAA Civil Aircraft Registry (verifiable at registry.faa.gov) and
            live ADS-B transponder data. Nothing is self-reported.
          </div>
          <div className="mt-2 font-mono text-[10px] uppercase tracking-widest">
            Prepared by {org?.name ?? "—"} · Powered by ALTIMETER
          </div>
        </div>
      </div>
    </div>
  );
}
