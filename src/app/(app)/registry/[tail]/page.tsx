import { and, desc, eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { addToContacts, addToWatch, createShareLink, revokeShareLink } from "../actions";

export const dynamic = "force-dynamic";

const REGISTRANT_TYPE: Record<string, string> = {
  "1": "Individual",
  "2": "Partnership",
  "3": "Corporation",
  "4": "Co-Owned",
  "5": "Government",
  "7": "LLC",
  "8": "Non-Citizen Corp",
  "9": "Non-Citizen Co-Owned",
};

function fmtDate(d: string | null | undefined) {
  if (!d || d.length !== 8 || d === "00000000") return null;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
}

function yearsHeld(fromYmd: string | null | undefined, toYmd?: string | null) {
  const from = fmtDate(fromYmd);
  if (!from) return null;
  const start = new Date(from).getTime();
  const end = toYmd ? new Date(fmtDate(toYmd) ?? Date.now()).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const yrs = (end - start) / (365.25 * 86400_000);
  if (yrs < 1) return `${Math.max(1, Math.round(yrs * 12))} mo`;
  return `${yrs.toFixed(1)} yr`;
}

export default async function AircraftDossier({
  params,
}: {
  params: Promise<{ tail: string }>;
}) {
  const { tail } = await params;
  // Accept "N126HR", "n126hr", or bare "126HR" — FAA stores without the N.
  const nNumber = decodeURIComponent(tail).trim().toUpperCase().replace(/^N/, "");
  if (!nNumber || nNumber.length > 6) notFound();

  const [reg] = await db
    .select()
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg) notFound();

  const [ref] = await db
    .select()
    .from(schema.faaAircraftRef)
    .where(eq(schema.faaAircraftRef.code, reg.mfrMdlCode))
    .limit(1);

  // Ownership chain: cancelled registrations of the SAME airframe
  // (serial + model code — serials repeat across manufacturers).
  const priorOwners = reg.serialNumber
    ? await db
        .select()
        .from(schema.faaDereg)
        .where(
          and(
            eq(schema.faaDereg.serialNumber, reg.serialNumber),
            eq(schema.faaDereg.mfrMdlCode, reg.mfrMdlCode),
          ),
        )
        .orderBy(desc(schema.faaDereg.cancelDate))
        .limit(30)
    : [];

  // The owner's other aircraft — fleet context sells.
  const ownerFleet = reg.registrantName
    ? await db
        .select({
          nNumber: schema.faaRegistrations.nNumber,
          serialNumber: schema.faaRegistrations.serialNumber,
          yearMfr: schema.faaRegistrations.yearMfr,
          make: schema.faaAircraftRef.make,
          model: schema.faaAircraftRef.model,
          certIssueDate: schema.faaRegistrations.certIssueDate,
        })
        .from(schema.faaRegistrations)
        .innerJoin(
          schema.faaAircraftRef,
          eq(schema.faaAircraftRef.code, schema.faaRegistrations.mfrMdlCode),
        )
        .where(
          and(
            eq(schema.faaRegistrations.registrantName, reg.registrantName),
            sql`${schema.faaRegistrations.nNumber} != ${reg.nNumber}`,
          ),
        )
        .limit(12)
    : [];

  // Flight picture (if this airframe has a Mode S hex).
  const icao = reg.modeSCodeHex?.trim().toLowerCase() ?? null;
  const flightStats = icao
    ? await db
        .select({
          sessions: sql<number>`count(*)::int`,
          lastSeenEpoch: sql<number | null>`extract(epoch from max(${schema.flightActivity.lastSeen}))::double precision`,
          firstSeenEpoch: sql<number | null>`extract(epoch from min(${schema.flightActivity.firstSeen}))::double precision`,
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
        .limit(10)
    : [];

  const [org] = await db.select().from(schema.organizations).limit(1);
  const watched = org
    ? await db
        .select({ id: schema.aircraftWatch.id })
        .from(schema.aircraftWatch)
        .where(
          and(
            eq(schema.aircraftWatch.organizationId, org.id),
            eq(schema.aircraftWatch.nNumber, nNumber),
          ),
        )
        .limit(1)
    : [];
  const inContacts = org
    ? await db
        .select({ id: schema.contacts.id })
        .from(schema.contacts)
        .where(
          and(
            eq(schema.contacts.organizationId, org.id),
            eq(schema.contacts.registryNNumber, nNumber),
          ),
        )
        .limit(1)
    : [];

  const daysQuiet = flightStats?.lastSeenEpoch
    ? Math.max(0, Math.floor((Date.now() / 1000 - Number(flightStats.lastSeenEpoch)) / 86400))
    : null;
  const ownerSince = fmtDate(reg.certIssueDate);
  const held = yearsHeld(reg.certIssueDate);

  // MODULE 10 — client report links for this aircraft.
  const shares = org
    ? await db
        .select()
        .from(schema.shareLinks)
        .where(
          and(
            eq(schema.shareLinks.organizationId, org.id),
            eq(schema.shareLinks.nNumber, nNumber),
            eq(schema.shareLinks.revoked, 0),
          ),
        )
        .orderBy(desc(schema.shareLinks.createdAt))
    : [];

  return (
    <div>
      {/* Header */}
      <div data-tour="dossier-head" className="mb-6 flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold font-mono text-acc">N{reg.nNumber}</h1>
        <span className="text-lg text-ink">
          {ref ? `${ref.make} ${ref.model}` : "Unknown type"}
        </span>
        {reg.yearMfr && <span className="text-sm text-mut">{reg.yearMfr}</span>}
        <span className="font-mono text-xs text-dim">S/N {reg.serialNumber || "—"}</span>
        {daysQuiet !== null &&
          (daysQuiet > 45 ? (
            <span className="rounded bg-bad/10 px-2 py-0.5 text-xs font-mono text-bad">
              GONE QUIET · {daysQuiet}d
            </span>
          ) : daysQuiet > 21 ? (
            <span className="rounded bg-warn/10 px-2 py-0.5 text-xs font-mono text-warn">
              SLOWING · {daysQuiet}d
            </span>
          ) : (
            <span className="rounded bg-good/10 px-2 py-0.5 text-xs font-mono text-good">
              ACTIVE · flew {daysQuiet}d ago
            </span>
          ))}
        <div className="ml-auto flex gap-1.5">
          {inContacts.length === 0 ? (
            <form action={addToContacts}>
              <input type="hidden" name="nNumber" value={reg.nNumber} />
              <button
                type="submit"
                className="rounded border border-good/40 px-3 py-1.5 text-xs text-good hover:bg-good/10 transition-colors"
              >
                + Contact
              </button>
            </form>
          ) : (
            <a
              href="/contacts"
              className="rounded border border-line px-3 py-1.5 text-xs text-mut hover:bg-panel2 transition-colors"
            >
              ✓ In contacts
            </a>
          )}
          {reg.modeSCodeHex &&
            (watched.length === 0 ? (
              <form action={addToWatch}>
                <input type="hidden" name="nNumber" value={reg.nNumber} />
                <button
                  type="submit"
                  className="rounded border border-acc/40 px-3 py-1.5 text-xs text-acc2 hover:bg-acc/10 transition-colors"
                >
                  ◉ Watch
                </button>
              </form>
            ) : (
              <a
                href="/signals"
                className="rounded border border-line px-3 py-1.5 text-xs text-mut hover:bg-panel2 transition-colors"
              >
                ◉ Watching
              </a>
            ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Current owner */}
        <div data-tour="owner" className="rounded-lg border border-line bg-panel">
          <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
            Current owner
          </div>
          <div className="px-4 py-4 space-y-2 text-sm">
            <div className="text-base font-semibold">
              {reg.registrantName ?? "—"}
              <span className="ml-2 text-[10px] font-normal text-dim">
                {REGISTRANT_TYPE[reg.registrantType ?? ""] ?? ""}
              </span>
            </div>
            <div className="text-mut">
              {[reg.street, reg.city, reg.state, reg.country]
                .filter(Boolean)
                .join(", ") || "No address on file"}
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-1 pt-2 font-mono text-xs text-dim">
              <span>
                owner since <span className="text-ink">{ownerSince ?? "—"}</span>
                {held && <span className="text-acc"> · {held}</span>}
              </span>
              <span>
                last action <span className="text-ink">{fmtDate(reg.lastActionDate) ?? "—"}</span>
              </span>
              {reg.modeSCodeHex && (
                <span>
                  hex <span className="text-ink">{reg.modeSCodeHex.trim().toLowerCase()}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Flight picture */}
        <div data-tour="flightpic" className="rounded-lg border border-line bg-panel">
          <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
            Flight picture
          </div>
          <div className="px-4 py-4 text-sm">
            {!icao ? (
              <div className="text-dim">
                No Mode S transponder code on file — this airframe can&apos;t be
                tracked via ADS-B.
              </div>
            ) : !flightStats?.sessions ? (
              <div className="text-dim">
                No flights recorded yet.{" "}
                {watched.length === 0
                  ? "Add to watchlist — history backfills automatically on the next sync."
                  : "Watching — history backfills on the next sync (data source quota permitting)."}
              </div>
            ) : (
              <>
                <div className="mb-3 flex gap-6 font-mono text-xs">
                  <span>
                    <span className="text-lg text-ink">{flightStats.sessions}</span>{" "}
                    <span className="text-dim">flights recorded</span>
                  </span>
                  <span>
                    <span className="text-lg text-ink">{daysQuiet}</span>{" "}
                    <span className="text-dim">days since last flight</span>
                  </span>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-wider text-mut">
                      <th className="py-1 pr-3 font-medium">Last seen</th>
                      <th className="py-1 pr-3 font-medium">Callsign</th>
                      <th className="py-1 pr-3 font-medium">From</th>
                      <th className="py-1 font-medium">To</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {recentFlights.map((f) => (
                      <tr key={f.id} className="border-t border-line/40">
                        <td className="py-1.5 pr-3 text-mut">
                          {f.lastSeen?.toISOString().slice(0, 10) ?? "—"}
                        </td>
                        <td className="py-1.5 pr-3 text-ink">{f.callsign ?? "—"}</td>
                        <td className="py-1.5 pr-3 text-mut">{f.depAirport ?? "?"}</td>
                        <td className="py-1.5 text-mut">{f.arrAirport ?? "?"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Ownership history */}
      <div data-tour="history" className="mt-6 rounded-lg border border-line bg-panel">
        <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
          Registry history — prior US registrations of this airframe
        </div>
        {priorOwners.length === 0 ? (
          <div className="px-4 py-5 text-sm text-dim">
            No deregistration events on file — this airframe has stayed
            continuously on the US registry. The FAA only publishes a separate
            record when a registration is cancelled (export, N-number change,
            or scrap), so the current owner record above is the full public
            trail for this aircraft.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Held until", "Owner", "Location", "Tail then", "Held for"].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {/* Current owner pinned on top for the full chain view */}
              <tr className="border-b border-line/50 bg-acc/5">
                <td className="px-4 py-2 font-mono text-good">current</td>
                <td className="px-4 py-2 font-semibold">{reg.registrantName ?? "—"}</td>
                <td className="px-4 py-2 text-mut">
                  {[reg.city, reg.state].filter(Boolean).join(", ") || "—"}
                </td>
                <td className="px-4 py-2 font-mono text-acc">N{reg.nNumber}</td>
                <td className="px-4 py-2 font-mono text-mut">
                  {held ? `${held} and counting` : "—"}
                </td>
              </tr>
              {priorOwners.map((o) => (
                <tr key={o.id} className="border-b border-line/50">
                  <td className="px-4 py-2 font-mono text-mut">
                    {fmtDate(o.cancelDate) ?? "unknown"}
                  </td>
                  <td className="px-4 py-2">{o.registrantName ?? "—"}</td>
                  <td className="px-4 py-2 text-mut">
                    {[o.city, o.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-4 py-2 font-mono text-dim">N{o.nNumber}</td>
                  <td className="px-4 py-2 font-mono text-dim">
                    {yearsHeld(o.airworthinessDate, o.cancelDate) ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="border-t border-line px-4 py-2 text-[11px] text-dim">
          Matched on serial number {reg.serialNumber || "—"} + FAA model code{" "}
          {reg.mfrMdlCode} — public record, verifiable against registry.faa.gov.
        </div>
      </div>

      {/* Owner's fleet */}
      {ownerFleet.length > 0 && (
        <div data-tour="fleet" className="mt-6 rounded-lg border border-line bg-panel">
          <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
            Owner&apos;s fleet — other aircraft registered to{" "}
            {reg.registrantName}
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Tail", "Aircraft", "Year", "Serial", "Owner since"].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ownerFleet.map((a) => (
                <tr key={a.nNumber} className="border-b border-line/50">
                  <td className="px-4 py-2 font-mono">
                    <a
                      href={`/registry/N${a.nNumber}`}
                      className="text-acc underline decoration-acc/30 underline-offset-2 hover:decoration-acc"
                    >
                      N{a.nNumber}
                    </a>
                  </td>
                  <td className="px-4 py-2">
                    {[a.make, a.model].filter(Boolean).join(" ") || "—"}
                  </td>
                  <td className="px-4 py-2 font-mono text-mut">{a.yearMfr ?? "—"}</td>
                  <td className="px-4 py-2 font-mono text-dim">{a.serialNumber || "—"}</td>
                  <td className="px-4 py-2 font-mono text-mut">
                    {fmtDate(a.certIssueDate) ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-line px-4 py-2 text-[11px] text-dim">
            {ownerFleet.length === 12 ? "First 12 shown — " : ""}A multi-aircraft
            owner is a fleet decision-maker: one relationship, many future deals.
          </div>
        </div>
      )}

      {/* MODULE 10 — Client report links */}
      <div data-tour="share" className="mt-6 rounded-lg border border-line bg-panel">
        <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
          Client report — branded shareable page for this aircraft
        </div>

        {shares.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Link", "Asking", "Views", "Last viewed", "Created", ""].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shares.map((s) => (
                <tr key={s.id} className="border-b border-line/50">
                  <td className="px-4 py-2 font-mono text-xs">
                    <a
                      href={`/share/${s.token}`}
                      target="_blank"
                      className="text-acc underline decoration-acc/30 underline-offset-2 hover:decoration-acc"
                    >
                      /share/{s.token}
                    </a>
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-mut">
                    {s.askingUsd != null ? `$${s.askingUsd.toLocaleString()}` : "—"}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">
                    {s.views > 0 ? (
                      <span className="text-good">{s.views}</span>
                    ) : (
                      <span className="text-dim">0</span>
                    )}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-mut">
                    {s.lastViewedAt ? s.lastViewedAt.toISOString().slice(0, 10) : "not yet"}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-dim">
                    {s.createdAt.toISOString().slice(0, 10)}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <form action={revokeShareLink}>
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="nNumber" value={reg.nNumber} />
                      <button
                        type="submit"
                        className="rounded border border-bad/40 px-2 py-1 text-[11px] text-bad hover:bg-bad/10 transition-colors"
                      >
                        Revoke
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <form action={createShareLink} className="flex flex-wrap items-end gap-3 px-4 py-4">
          <input type="hidden" name="nNumber" value={reg.nNumber} />
          <label className="flex-1 min-w-64 text-xs text-mut">
            Message to your client (optional)
            <input
              name="note"
              placeholder="e.g. As discussed — clean title chain, one owner since 2019."
              className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
            />
          </label>
          <label className="w-40 text-xs text-mut">
            Asking price USD (optional)
            <input
              name="askingUsd"
              placeholder="e.g. 4500000"
              inputMode="numeric"
              className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 font-mono text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
            />
          </label>
          <button
            type="submit"
            className="rounded border border-acc/40 bg-acc/10 px-4 py-2 text-sm text-acc2 hover:bg-acc/20 transition-colors"
          >
            ⧉ Create client link
          </button>
        </form>
        <div className="border-t border-line px-4 py-2 text-[11px] text-dim">
          The link is public but unguessable — send it to your buyer. Specs,
          title chain, and flight activity fill in automatically from the
          registry. Views are counted so you know if they opened it.
        </div>
      </div>
    </div>
  );
}
