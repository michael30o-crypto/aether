import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import {
  createListing,
  createListingShareLink,
  setListingStatus,
  updateAskingPrice,
} from "../listings/actions";
import { askLabel } from "@/lib/clients";
import { identifyModel } from "@/lib/aircraft-models";
import { usd } from "@/lib/money";
import Collapse from "@/components/Collapse";
import { ActionForm } from "@/components/Feedback";
import { cutoff, SHARE_DAYS } from "@/lib/public-links";
import { NEXT_STATUS } from "../listings/status";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = {
  active: "bg-good/10 text-good",
  "under-contract": "bg-warn/10 text-warn",
  sold: "bg-acc/10 text-acc2",
  "off-market": "bg-panel2 text-dim",
};

const STATUS_LABEL: Record<string, string> = {
  active: "ACTIVE",
  "under-contract": "UNDER CONTRACT",
  sold: "SOLD",
  "off-market": "OFF MARKET",
};

function AskingPriceFields({ price }: { price?: number | null }) {
  return <>
    <label>Asking price USD<input name="askingUsd" defaultValue={price ?? ""} placeholder="$4.5M" /></label>
    <label>Seller confirmation date<input type="date" name="askConfirmedAt" max={new Date().toISOString().slice(0, 10)} /></label>
    <label>Confirmation reference<input name="askSource" maxLength={250} placeholder="Seller call or signed mandate" /></label>
    <p className="hint full">Only add both fields if you confirmed this price with the seller or their representative. The reference stays private. Without both, leave them blank to record an unconfirmed ask.</p>
  </>;
}

export default async function ListingsPage() {
  const { org } = await requireSession();

  const rows = await db
    .select({
      listing: schema.listings,
      make: schema.faaAircraftRef.make,
      model: schema.faaAircraftRef.model,
      yearMfr: schema.faaRegistrations.yearMfr,
      serialNumber: schema.faaRegistrations.serialNumber,
      registrantName: schema.faaRegistrations.registrantName,
    })
    .from(schema.listings)
    .innerJoin(
      schema.faaRegistrations,
      eq(schema.faaRegistrations.nNumber, schema.listings.nNumber),
    )
    .leftJoin(
      schema.faaAircraftRef,
      eq(schema.faaAircraftRef.code, schema.faaRegistrations.mfrMdlCode),
    )
    .where(eq(schema.listings.organizationId, org.id))
    .orderBy(desc(schema.listings.createdAt));

  // Client-link engagement per aircraft on this page.
  const nNumbers = rows.map((r) => r.listing.nNumber);
  const shareStats = nNumbers.length
    ? await db
        .select({
          nNumber: schema.shareLinks.nNumber,
          links: sql<number>`count(*)::int`,
          views: sql<number>`coalesce(sum(${schema.shareLinks.views}), 0)::int`,
        })
        .from(schema.shareLinks)
        .where(and(eq(schema.shareLinks.organizationId, org.id),
          eq(schema.shareLinks.revoked, 0), gt(schema.shareLinks.createdAt, cutoff(SHARE_DAYS)),
          inArray(schema.shareLinks.nNumber, nNumbers)))
        .groupBy(schema.shareLinks.nNumber)
    : [];
  const statsByN = new Map(shareStats.map((s) => [s.nNumber, s]));

  const live = rows.filter((r) =>
    r.listing.kind === "sale" && ["active", "under-contract"].includes(r.listing.status),
  );
  const totalAsk = live.reduce((s, r) => s + (r.listing.askingUsd ?? 0), 0);

  return (
    <div>
      {live.length > 0 && (
        <div className="mb-4 font-mono text-sm text-mut">
          {live.length} sale {live.length === 1 ? "listing" : "listings"} ·{" "}
          <span className="text-ink">${totalAsk.toLocaleString()}</span> total recorded ask
        </div>
      )}

      <Collapse label="New listing">
        <ActionForm reset
          action={createListing}
          className="editor surface"
        >
        <label className="w-32 text-xs text-mut">
          Tail number
          <input
            name="tail"
            placeholder="N126HR"
            required
            className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 font-mono text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
          />
        </label>
        <label className="w-36 text-xs text-mut">
          Kind
          <select
            name="kind"
            className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 text-sm text-ink focus:border-acc focus:outline-none"
          >
            <option value="sale">For sale</option>
            <option value="acquisition">Acquisition</option>
          </select>
        </label>
        <label className="wide">
          Private notes (optional)
          <input
            name="notes"
            placeholder="e.g. Owner wants a quiet sale, engines on programs."
            className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
          />
        </label>
          <AskingPriceFields />
          <button
            type="submit"
            className="primary-button"
          >
            List aircraft
          </button>
        </ActionForm>
      </Collapse>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel px-4 py-8 text-center text-sm text-dim">
          No listings yet. Choose New listing and enter a US registration.
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-panel data-scroll">
          <table className="records" aria-label="My listings">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {[
                  "Tail",
                  "Aircraft",
                  "Status",
                  "Asking",
                  "Client links",
                  "Notes",
                  "Actions",
                ].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ listing: l, make, model, yearMfr, serialNumber }) => {
                const stats = statsByN.get(l.nNumber);
                return (
                  <tr key={l.id} className="border-b border-line/50 align-top">
                    <td className="px-4 py-3 font-mono">
                      <a
                        href={`/registry/N${l.nNumber}`}
                        className="text-acc underline decoration-acc/30 underline-offset-2 hover:decoration-acc"
                      >
                        N{l.nNumber}
                      </a>
                      {l.kind === "acquisition" && (
                        <div className="mt-1 text-[10px] uppercase tracking-wider text-dim">
                          acquisition
                        </div>
                      )}
                    </td>
                    <td data-label="Aircraft" className="px-4 py-3">
                      {[yearMfr, make, identifyModel(make, model, serialNumber).name].filter(Boolean).join(" ") || "—"}
                      <div className="font-mono text-[11px] text-dim">
                        S/N {serialNumber || "—"}
                      </div>
                    </td>
                    <td data-label="Status" className="px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[11px] ${STATUS_STYLE[l.status] ?? ""}`}
                      >
                        {STATUS_LABEL[l.status] ?? l.status}
                      </span>
                    </td>
                    <td data-label="Asking" className="px-4 py-3 font-mono">
                      {l.askingUsd != null ? usd(l.askingUsd, true) : "Not recorded"}
                      {l.askingUsd != null && l.kind === "sale" && <small className="block text-mut">
                        {askLabel(l.askConfirmedAt)}
                        {l.askConfirmedAt && ` · ${l.askConfirmedAt.toISOString().slice(0, 10)} · ${l.askSource}`}
                      </small>}
                    </td>
                    <td data-label="Reports" className="px-4 py-3 font-mono text-xs">
                      {stats ? (
                        <>
                          {stats.links} link{stats.links === 1 ? "" : "s"} ·{" "}
                          <span
                            className={stats.views > 0 ? "text-good" : "text-dim"}
                          >
                            {stats.views} view{stats.views === 1 ? "" : "s"}
                          </span>
                        </>
                      ) : (
                        <span className="text-dim">none yet</span>
                      )}
                    </td>
                    <td data-label="Notes" className="max-w-56 px-4 py-3 text-xs text-mut">
                      {l.notes ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {l.kind === "sale" && l.status === "active" && <details>
                          <summary className="secondary-button">Update ask</summary>
                          <ActionForm key={l.updatedAt.toISOString()} action={updateAskingPrice} className="field-stack my-3" reset>
                            <input type="hidden" name="id" value={l.id} />
                            <AskingPriceFields price={l.askingUsd} />
                            <p className="hint">Saving replaces prior confirmation. Shared reports keep their original prices until revoked.</p>
                            <button className="primary-button">Save ask</button>
                          </ActionForm>
                        </details>}
                        {l.kind === "sale" && l.status === "active" && <ActionForm action={createListingShareLink}>
                          <input type="hidden" name="id" value={l.id} />
                          <button
                            type="submit"
                            className="rounded border border-acc/40 px-2 py-1 text-[11px] text-acc2 hover:bg-acc/10 transition-colors"
                          >
                            Create report
                          </button>
                        </ActionForm>}
                        {stats && <a className="text-link" href={`/registry/N${l.nNumber}#reports`}>Manage links</a>}
                        {(NEXT_STATUS[l.status] ?? []).map((s) => (
                          <ActionForm key={s} action={setListingStatus} confirm={s === "sold" ? "Mark this aircraft sold? This cannot be undone." : undefined}>
                            <input type="hidden" name="id" value={l.id} />
                            <input type="hidden" name="status" value={s} />
                            <input type="hidden" name="previous" value={l.status} />
                            <button
                              type="submit"
                              className="rounded border border-line px-2 py-1 text-[11px] text-mut hover:bg-panel2 hover:text-ink transition-colors"
                            >
                              {STATUS_LABEL[s]}
                            </button>
                          </ActionForm>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="border-t border-line px-4 py-2 text-[11px] text-dim">
            Reports include the asking price, not private notes. Active links expire after {SHARE_DAYS} days.
          </div>
        </div>
      )}
    </div>
  );
}
