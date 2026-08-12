import { desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import {
  createListing,
  createListingShareLink,
  setListingStatus,
} from "./actions";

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

// The sensible next moves from each status.
const NEXT_STATUS: Record<string, string[]> = {
  active: ["under-contract", "off-market"],
  "under-contract": ["sold", "active"],
  sold: [],
  "off-market": ["active"],
};

export default async function ListingsPage() {
  const [org] = await db.select().from(schema.organizations).limit(1);

  const rows = org
    ? await db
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
        .orderBy(desc(schema.listings.createdAt))
    : [];

  // Client-link engagement per aircraft on this page.
  const nNumbers = rows.map((r) => r.listing.nNumber);
  const shareStats = nNumbers.length
    ? await db
        .select({
          nNumber: schema.shareLinks.nNumber,
          links: sql<number>`count(*)::int`,
          views: sql<number>`coalesce(sum(${schema.shareLinks.views}), 0)::int`,
          lastToken: sql<string | null>`max(${schema.shareLinks.token})`,
        })
        .from(schema.shareLinks)
        .where(inArray(schema.shareLinks.nNumber, nNumbers))
        .groupBy(schema.shareLinks.nNumber)
    : [];
  const statsByN = new Map(shareStats.map((s) => [s.nNumber, s]));

  const live = rows.filter((r) =>
    ["active", "under-contract"].includes(r.listing.status),
  );
  const totalAsk = live.reduce((s, r) => s + (r.listing.askingUsd ?? 0), 0);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold">Listings</h1>
        <span className="text-sm text-mut">
          your inventory — specs auto-filled from the registry
        </span>
        {live.length > 0 && (
          <span className="ml-auto font-mono text-sm text-mut">
            {live.length} live ·{" "}
            <span className="text-ink">${totalAsk.toLocaleString()}</span> on
            the market
          </span>
        )}
      </div>

      {/* New listing */}
      <form
        action={createListing}
        className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border border-line bg-panel px-4 py-4"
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
        <label className="w-40 text-xs text-mut">
          Asking price USD
          <input
            name="askingUsd"
            placeholder="e.g. 4500000"
            inputMode="numeric"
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
        <label className="flex-1 min-w-48 text-xs text-mut">
          Private notes (optional)
          <input
            name="notes"
            placeholder="e.g. Owner wants a quiet sale, engines on programs."
            className="mt-1 w-full rounded border border-line bg-bg2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
          />
        </label>
        <button
          type="submit"
          className="rounded border border-acc/40 bg-acc/10 px-4 py-2 text-sm text-acc2 hover:bg-acc/20 transition-colors"
        >
          + List aircraft
        </button>
      </form>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel px-4 py-8 text-center text-sm text-dim">
          No listings yet. Type a tail number above — every spec fills in from
          the FAA record, nothing to type twice.
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-panel">
          <table className="w-full text-sm">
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
                    <td className="px-4 py-3">
                      {[yearMfr, make, model].filter(Boolean).join(" ") || "—"}
                      <div className="font-mono text-[11px] text-dim">
                        S/N {serialNumber || "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 font-mono text-[11px] ${STATUS_STYLE[l.status] ?? ""}`}
                      >
                        {STATUS_LABEL[l.status] ?? l.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      {l.askingUsd != null
                        ? `$${l.askingUsd.toLocaleString()}`
                        : "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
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
                    <td className="max-w-56 px-4 py-3 text-xs text-mut">
                      {l.notes ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        <form action={createListingShareLink}>
                          <input type="hidden" name="id" value={l.id} />
                          <button
                            type="submit"
                            className="rounded border border-acc/40 px-2 py-1 text-[11px] text-acc2 hover:bg-acc/10 transition-colors"
                          >
                            ⧉ Client link
                          </button>
                        </form>
                        {(NEXT_STATUS[l.status] ?? []).map((s) => (
                          <form key={s} action={setListingStatus}>
                            <input type="hidden" name="id" value={l.id} />
                            <input type="hidden" name="status" value={s} />
                            <button
                              type="submit"
                              className="rounded border border-line px-2 py-1 text-[11px] text-mut hover:bg-panel2 hover:text-ink transition-colors"
                            >
                              → {STATUS_LABEL[s]}
                            </button>
                          </form>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="border-t border-line px-4 py-2 text-[11px] text-dim">
            ⧉ Client link creates a branded public report page for the buyer —
            it carries the asking price and counts views. Manage or revoke
            links from the aircraft&apos;s dossier.
          </div>
        </div>
      )}
    </div>
  );
}
