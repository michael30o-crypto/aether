import { and, desc, eq, gt, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { dataMode, observationSource } from "@/lib/data-mode";
import { observationDate } from "@/lib/signals";
import { aircraftEstimate, estimateBasis, fetchCompsForType } from "@/lib/valuation";
import { identifyModel } from "@/lib/aircraft-models";
import { askLabel } from "@/lib/clients";
import ModelEvidence from "@/components/ModelEvidence";
import { cutoff, expiresOn, SHARE_DAYS } from "@/lib/public-links";
import { ActionForm } from "@/components/Feedback";
import AircraftBanner from "@/components/AircraftBanner";
import CopyLink from "../../esign/CopyLink";
import { usd } from "@/lib/money";
import { addToContacts, addToWatch, createShareLink, revokeShareLink } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Aircraft record" };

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
  const { org } = await requireSession();
  // Accept "N126HR", "n126hr", or bare "126HR" — FAA stores without the N.
  const nNumber = tail.trim().toUpperCase().replace(/^N/, "");
  if (!/^[1-9][0-9A-Z]{0,4}$/.test(nNumber)) notFound();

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
  const flightStats = icao && dataMode() !== "registry"
    ? await db
        .select({
          sessions: sql<number>`count(*)::int`,
          lastSeenEpoch: sql<number | null>`extract(epoch from max(${schema.flightActivity.lastSeen}))::double precision`,
          firstSeenEpoch: sql<number | null>`extract(epoch from min(${schema.flightActivity.firstSeen}))::double precision`,
          nowEpoch: sql<number>`extract(epoch from now())::double precision`,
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
        .limit(10)
    : [];

  const watched = await db
    .select({ id: schema.aircraftWatch.id })
    .from(schema.aircraftWatch)
    .where(
      and(
        eq(schema.aircraftWatch.organizationId, org.id),
        eq(schema.aircraftWatch.nNumber, nNumber),
      ),
    )
    .limit(1);
  const inContacts = await db
    .select({ id: schema.contacts.id })
    .from(schema.contacts)
    .where(
      and(
        eq(schema.contacts.organizationId, org.id),
        eq(schema.contacts.registryNNumber, nNumber),
      ),
    )
    .limit(1);

  const daysQuiet = flightStats?.lastSeenEpoch
    ? Math.max(
        0,
        Math.floor(
          (Number(flightStats.nowEpoch) - Number(flightStats.lastSeenEpoch)) /
            86400,
        ),
      )
    : null;
  const ownerSince = fmtDate(reg.certIssueDate);
  const held = yearsHeld(reg.certIssueDate);

  const type = identifyModel(ref?.make, ref?.model, reg.serialNumber);
  const l = schema.listings;
  const [comps, [listing]] = await Promise.all([
    ref ? fetchCompsForType(ref.make, type.name, org.id) : [],
    db.select({ ask: l.askingUsd, confirmed: l.askConfirmedAt, source: l.askSource }).from(l)
      .where(and(eq(l.organizationId, org.id), eq(l.nNumber, nNumber), eq(l.kind, "sale"), eq(l.status, "active"))),
  ]);
  const valuation = ref ? aircraftEstimate({make: ref.make, model: type.name, yearMfr: reg.yearMfr}, comps) : null;

  // MODULE 10 — client report links for this aircraft.
  const shares = await db
    .select()
    .from(schema.shareLinks)
    .where(
      and(
        eq(schema.shareLinks.organizationId, org.id),
        eq(schema.shareLinks.nNumber, nNumber),
        eq(schema.shareLinks.revoked, 0),
        gt(schema.shareLinks.createdAt, cutoff(SHARE_DAYS)),
      ),
    )
    .orderBy(desc(schema.shareLinks.createdAt));

  return (
    <div className="dossier">
      <AircraftBanner>
        <p className="eyebrow">US registration · {dataMode() === "sample" ? "Sample data" : "FAA"}</p>
        <h1>N{reg.nNumber}</h1>
        <p className="model">{[reg.yearMfr, ref?.make, type.name].filter(Boolean).join(" ") || "Unknown type"}</p>
        <p>Serial {reg.serialNumber || "not recorded"}{ref?.model && ref.model !== type.name && ` · Registered as ${ref.model}`}</p>
        <p className="price-line">{listing?.ask != null ? `${usd(listing.ask, true)} · ${askLabel(listing.confirmed)}`
          : valuation ? `${usd(valuation.mid)} · ${estimateBasis(valuation.compCount)}` : "Price unknown"}</p>
        {listing?.confirmed && <p className="match-note">Confirmed {listing.confirmed.toISOString().slice(0, 10)} · {listing.source}</p>}
        {!listing && <p className="match-note">No active sale listing in this workspace.</p>}
      </AircraftBanner>
      {type.profile && <div className="mt-3"><ModelEvidence {...type} />
        <p className="hint mt-1">Model specifications only. Confirm this aircraft’s cabin and payload for the intended mission.</p>
      </div>}
      {reg.statusCode && !["V", "T"].includes(reg.statusCode) && <p className="note text-warn">FAA status {reg.statusCode}. Verify current registration before outreach. Excluded from buyer matching.</p>}
      <div className="between my-4">
        <div className="actions">
          {inContacts.length === 0 ? reg.registrantName && (
            <ActionForm action={addToContacts}>
              <input type="hidden" name="nNumber" value={reg.nNumber} />
              <button
                type="submit"
                className="secondary-button"
              >
                Add owner
              </button>
            </ActionForm>
          ) : (
            <a
              href={`/contacts?person=${inContacts[0].id}#person`}
              className="secondary-button"
            >
              View contact
            </a>
          )}
          {reg.modeSCodeHex &&
            (watched.length === 0 ? (
              <ActionForm action={addToWatch}>
                <input type="hidden" name="nNumber" value={reg.nNumber} />
                <button
                  type="submit"
                  className="primary-button"
                >
                  Watch
                </button>
              </ActionForm>
            ) : (
              <a
                href={`/prospect?tab=signals#watch-${watched[0].id}`}
                className="secondary-button"
              >
                View watchlist
              </a>
            ))}
        </div>
        <a href="#reports" className="primary-button">Share report</a>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Current owner */}
        <div data-tour="owner" className="rounded-lg border border-line bg-panel">
          <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
            Registered owner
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
                registration issued <span className="text-ink">{ownerSince ?? "—"}</span>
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
        <div className="surface data-scroll">
          <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
            Flight observations · {observationSource()}
          </div>
          <div className="px-4 py-4 text-sm">
            {!icao ? (
              <div className="text-dim">
                No Mode S transponder code on file — this airframe can&apos;t be
                tracked via ADS-B.
              </div>
            ) : !flightStats?.sessions ? (
              <div className="text-dim">
                No observations on file. Coverage and history depend on the data provider.
              </div>
            ) : (
              <>
                <div className="mb-3 flex gap-6 font-mono text-xs">
                  <span>
                    <span className="text-lg text-ink">{flightStats.sessions}</span>{" "}
                    <span className="text-dim">recorded sessions</span>
                  </span>
                  <span>
                    <span className="text-lg text-ink">{daysQuiet}</span>{" "}
                    <span className="text-dim">days since last observation</span>
                  </span>
                </div>
                <table className="w-full text-xs" aria-label="Recorded observations">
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
                          {observationDate(f.lastSeen)}
                        </td>
                        <td className="py-1.5 pr-3 text-ink">{f.callsign ?? "—"}</td>
                        <td className="py-1.5 pr-3 text-mut">{f.depAirport ?? "—"}</td>
                        <td className="py-1.5 text-mut">{f.arrAirport ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Market valuation */}
      {valuation && (
        <div className="mt-6 rounded-lg border border-line bg-panel">
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
            <span className="text-[11px] uppercase tracking-wider text-mut">
              {estimateBasis(valuation.compCount)}
            </span>
            <a href="/market?tab=comps" className="text-link">
              manage comps →
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-8 px-4 py-4">
            <div>
              <div className="text-[10px] uppercase tracking-widest text-dim">Estimated value</div>
              <div className="text-2xl font-mono text-ink">
                {usd(valuation.mid)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-widest text-dim">Range</div>
              <div className="font-mono text-sm text-mut">
                {usd(valuation.low)} – {usd(valuation.high)}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-widest text-dim">Confidence</div>
              <span
                className={`rounded px-2 py-0.5 font-mono text-xs ${
                  valuation.confidence === "high"
                    ? "bg-good/10 text-good"
                    : valuation.confidence === "medium"
                      ? "bg-warn/10 text-warn"
                      : "bg-bad/10 text-bad"
                }`}
              >
                {valuation.compCount ? valuation.confidence.toUpperCase() : "UNVERIFIED"}
              </span>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-widest text-dim">Market data</div>
              <div className="font-mono text-sm text-mut">
                {valuation.compCount > 0
                  ? `${valuation.compCount} comp${valuation.compCount === 1 ? "" : "s"} used`
                  : "no comps — curve only"}
              </div>
            </div>
          </div>
          <div className="border-t border-line px-4 py-3">
            <div className="mb-1 text-[10px] uppercase tracking-widest text-dim">
              How this number was built
            </div>
            <ul className="space-y-0.5 font-mono text-[11px] text-mut">
              {valuation.basis.map((b, i) => (
                <li key={i}>· {b}</li>
              ))}
            </ul>
            <div className="mt-2 text-[11px] text-dim">
              Not a certified appraisal. Check the price sources, maintenance records and condition separately.
            </div>
          </div>
        </div>
      )}

      {/* Ownership history */}
      <div className="mt-6 surface data-scroll">
        <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
          Registry history — prior US registrations of this airframe
        </div>
        {priorOwners.length === 0 ? (
          <div className="px-4 py-5 text-sm text-dim">
            No matching cancellations in the imported data. This is not proof of continuous registration or clear title.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Cancelled", "Registrant", "Location", "Tail", "Registration age"].map((h) => (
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
                    Not recorded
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
        <div className="mt-6 surface data-scroll">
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
                    {[a.make, identifyModel(a.make, a.model, a.serialNumber).name].filter(Boolean).join(" ") || "—"}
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
            {ownerFleet.length === 12 ? "First 12 shown. " : ""}A matching name does not establish common beneficial ownership.
          </div>
        </div>
      )}

      {/* MODULE 10 — Client report links */}
      <div id="reports" className="mt-6 surface">
        <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
          Client reports
        </div>

        {shares.length > 0 && (
          <table className="records" aria-label="Active report links">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Link", "Asking", "Views", "Last viewed", "Expires", "Access"].map((h) => (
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
                      View report
                    </a>
                    <CopyLink path={`/share/${s.token}`} />
                  </td>
                  <td data-label="Asking" className="px-4 py-2 font-mono text-xs text-mut">
                    {s.askingUsd != null ? `$${s.askingUsd.toLocaleString()}` : "—"}
                  </td>
                  <td data-label="Views" className="px-4 py-2 font-mono text-xs">
                    {s.views > 0 ? (
                      <span className="text-good">{s.views}</span>
                    ) : (
                      <span className="text-dim">0</span>
                    )}
                  </td>
                  <td data-label="Last viewed" className="px-4 py-2 font-mono text-xs text-mut">
                    {s.lastViewedAt ? s.lastViewedAt.toISOString().slice(0, 10) : "not yet"}
                  </td>
                  <td data-label="Expires" className="px-4 py-2 font-mono text-xs text-dim">
                    {expiresOn(s.createdAt, SHARE_DAYS).toISOString().slice(0, 10)}
                  </td>
                  <td className="px-4 py-2 text-right">
                    <ActionForm action={revokeShareLink} confirm="Revoke this client link? It will stop working immediately.">
                      <input type="hidden" name="id" value={s.id} />
                      <input type="hidden" name="nNumber" value={reg.nNumber} />
                      <button
                        type="submit"
                        className="rounded border border-bad/40 px-2 py-1 text-[11px] text-bad hover:bg-bad/10 transition-colors"
                      >
                        Revoke
                      </button>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <ActionForm action={createShareLink} className="editor" reset>
          <input type="hidden" name="nNumber" value={reg.nNumber} />
          <label className="wide">
            Message to your client (optional)
            <input
              name="note"
              maxLength={2000}
              placeholder="What should the buyer review?"
              className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
            />
          </label>
          <label className="w-40 text-xs text-mut">
            Asking price USD (optional)
            <input
              name="askingUsd"
              defaultValue={listing?.ask ?? ""}
              placeholder="e.g. 4500000"
              inputMode="numeric"
              className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 font-mono text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
            />
          </label>
          <button
            type="submit"
            className="primary-button"
          >
            Create client link
          </button>
        </ActionForm>
        <div className="border-t border-line px-4 py-2 text-[11px] text-dim">
          Anyone with this link can view the report for {SHARE_DAYS} days. It includes your message and asking price, not internal notes. Views include repeat visits.
        </div>
      </div>
    </div>
  );
}
