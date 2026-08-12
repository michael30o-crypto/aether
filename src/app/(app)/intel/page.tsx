import Link from "next/link";
import { marketScan, marketScanWorld, fleetStats } from "@/lib/flight-sync";
import { addToContacts, addToWatch, addWorldToWatch } from "../registry/actions";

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

function fmtEpoch(epoch: number) {
  const d = new Date(epoch * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export default async function Intel({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const params = await searchParams;
  const mode = params.mode === "quiet" ? "quiet" : "active";
  const scope = params.scope === "world" ? "world" : "us";
  const make = params.make?.trim() || undefined;
  const model = params.model?.trim() || undefined;
  const state = params.state?.trim() || undefined;
  const country = params.country?.trim() || undefined;
  const quietDays = Number(params.quietDays) || 21;

  const [rows, worldRows, fleet] = await Promise.all([
    scope === "us"
      ? marketScan({ mode, make, model, state, quietDays })
      : Promise.resolve([]),
    scope === "world"
      ? marketScanWorld({ mode, make, model, country, quietDays })
      : Promise.resolve([]),
    fleetStats(),
  ]);

  const qs = (m: string, s = scope) => {
    const p = new URLSearchParams();
    p.set("mode", m);
    p.set("scope", s);
    if (make) p.set("make", make);
    if (model) p.set("model", model);
    if (state && s === "us") p.set("state", state);
    if (country && s === "world") p.set("country", country);
    if (m === "quiet") p.set("quietDays", String(quietDays));
    return `/intel?${p.toString()}`;
  };

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Intelligence</h1>
        <span className="text-xs text-dim font-mono">
          full-sky activity × FAA + worldwide registry · the whole market, queryable
        </span>
      </div>

      <div className="flex items-center gap-3 mb-4">
        <Link
          href={qs("active")}
          className={`rounded border px-4 py-2 text-sm transition-colors ${
            mode === "active"
              ? "border-good/50 bg-good/10 text-good"
              : "border-line bg-panel text-mut hover:text-ink"
          }`}
        >
          ▲ In the air (24h)
        </Link>
        <Link
          href={qs("quiet")}
          className={`rounded border px-4 py-2 text-sm transition-colors ${
            mode === "quiet"
              ? "border-warn/50 bg-warn/10 text-warn"
              : "border-line bg-panel text-mut hover:text-ink"
          }`}
        >
          ◌ Gone quiet ({quietDays}d+)
        </Link>
        <span className="mx-1 h-5 w-px bg-line" />
        <Link
          href={qs(mode, "us")}
          className={`rounded border px-4 py-2 text-sm transition-colors ${
            scope === "us"
              ? "border-acc/50 bg-acc/10 text-acc2"
              : "border-line bg-panel text-mut hover:text-ink"
          }`}
        >
          🇺🇸 US registry
        </Link>
        <Link
          href={qs(mode, "world")}
          className={`rounded border px-4 py-2 text-sm transition-colors ${
            scope === "world"
              ? "border-acc/50 bg-acc/10 text-acc2"
              : "border-line bg-panel text-mut hover:text-ink"
          }`}
        >
          🌍 Worldwide
        </Link>
        <span className="text-xs text-mut font-mono ml-2">
          {fleet.seenTotal.toLocaleString()} aircraft in radar history ·{" "}
          {fleet.seen24h.toLocaleString()} seen in 24h
        </span>
      </div>

      <form
        method="GET"
        className="flex flex-wrap items-end gap-3 mb-6 rounded-lg border border-line bg-panel p-4"
      >
        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="scope" value={scope} />
        {(
          scope === "us"
            ? ([
                ["make", "Make", "GULFSTREAM", make],
                ["model", "Model", "G550", model],
                ["state", "State", "FL", state],
              ] as const)
            : ([
                ["make", "Make", "Gulfstream", make],
                ["model", "Model", "G650", model],
                ["country", "Country", "Germany", country],
              ] as const)
        ).map(([name, label, ph, val]) => (
          <label key={name} className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-mut font-mono">
              {label}
            </span>
            <input
              name={name}
              defaultValue={val ?? ""}
              placeholder={ph}
              className="rounded border border-line bg-panel2 px-3 py-1.5 text-sm text-ink placeholder:text-dim w-40 focus:border-acc/60 focus:outline-none"
            />
          </label>
        ))}
        {mode === "quiet" && (
          <label className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-mut font-mono">
              Quiet ≥ days
            </span>
            <input
              name="quietDays"
              type="number"
              min={1}
              defaultValue={quietDays}
              className="rounded border border-line bg-panel2 px-3 py-1.5 text-sm text-ink w-24 focus:border-acc/60 focus:outline-none"
            />
          </label>
        )}
        <button
          type="submit"
          className="rounded border border-acc/40 bg-acc/10 px-4 py-1.5 text-sm text-acc2 hover:bg-acc/20 transition-colors"
        >
          Scan market
        </button>
      </form>

      {(scope === "us" ? rows.length : worldRows.length) === 0 ? (
        <div className="rounded-lg border border-line bg-panel p-8 max-w-xl text-sm text-mut leading-relaxed">
          <div className="text-[11px] uppercase tracking-wider text-acc mb-3 font-mono">
            Module 03 — Market intelligence
          </div>
          {mode === "quiet" ? (
            <>
              No aircraft match yet — &quot;gone quiet&quot; compares each
              airframe&apos;s last sighting against your radar history, so it
              gets sharper the longer full-sky syncs run. Keep syncing (or
              schedule it) and this tab becomes your sell-side lead list:
              owners whose jets stopped flying.
            </>
          ) : (
            <>
              Nothing matches those filters in the last 24 hours. Run a{" "}
              <Link href="/signals" className="text-acc hover:text-acc2">
                full-sky sync
              </Link>{" "}
              and try again — every sync snapshots ~7,000 US aircraft.
            </>
          )}
        </div>
      ) : scope === "world" ? (
        <div className="rounded-lg border border-line bg-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {[
                  "Reg",
                  "Aircraft",
                  "Operator",
                  "Owner",
                  "Country",
                  "Sightings",
                  "Last seen",
                  mode === "quiet" ? "Days quiet" : "",
                  "",
                ]
                  .filter((h, i) => h !== "" || i === 8)
                  .map((h, i) => (
                    <th key={i} className="px-4 py-3 font-medium">
                      {h}
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {worldRows.map((r) => (
                <tr
                  key={r.icao24}
                  className="border-b border-line/50 last:border-0 hover:bg-panel2/50"
                >
                  <td className="px-4 py-2.5 font-mono text-acc2">
                    {r.registration ?? r.icao24}
                  </td>
                  <td className="px-4 py-2.5 text-mut max-w-56 truncate">
                    {[r.manufacturer, r.model].filter(Boolean).join(" ") || "—"}
                  </td>
                  <td className="px-4 py-2.5 text-ink max-w-48 truncate">
                    {r.operator ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 text-mut max-w-48 truncate">
                    {r.owner ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 text-mut">{r.country ?? "—"}</td>
                  <td className="px-4 py-2.5 font-mono text-mut">{r.sessions}</td>
                  <td className="px-4 py-2.5 font-mono text-mut text-xs">
                    {fmtEpoch(r.lastSeenEpoch)}
                  </td>
                  {mode === "quiet" && (
                    <td className="px-4 py-2.5 font-mono text-warn">
                      {r.daysQuiet}
                    </td>
                  )}
                  <td className="px-4 py-2.5">
                    <form action={addWorldToWatch}>
                      <input type="hidden" name="icao24" value={r.icao24} />
                      <button
                        type="submit"
                        className="rounded border border-line bg-panel2 px-2 py-1 text-[11px] text-mut hover:text-ink hover:border-acc/40 transition-colors"
                        title="Add to watchlist"
                      >
                        ◉ Watch
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {[
                  "Owner",
                  "Type",
                  "Aircraft",
                  "Tail",
                  "State",
                  "Sightings",
                  "Last seen",
                  mode === "quiet" ? "Days quiet" : "",
                  "",
                ]
                  .filter((h, i) => h !== "" || i === 8)
                  .map((h, i) => (
                    <th key={i} className="px-4 py-3 font-medium">
                      {h}
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.icao24}
                  className="border-b border-line/50 last:border-0 hover:bg-panel2/50"
                >
                  <td className="px-4 py-2.5 text-ink max-w-56 truncate">
                    {r.registrantName ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 text-mut text-xs">
                    {REGISTRANT_TYPE[r.registrantType ?? ""] ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 text-mut max-w-56 truncate">
                    {r.make ? `${r.make} ${r.model}` : "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono">
                    <a
                      href={`/registry/N${r.nNumber}`}
                      className="text-acc2 hover:text-acc underline decoration-acc/30 underline-offset-2"
                    >
                      N{r.nNumber}
                    </a>
                  </td>
                  <td className="px-4 py-2.5 text-mut">{r.regState ?? "—"}</td>
                  <td className="px-4 py-2.5 font-mono text-mut">
                    {r.sessions}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-mut text-xs">
                    {fmtEpoch(r.lastSeenEpoch)}
                  </td>
                  {mode === "quiet" && (
                    <td className="px-4 py-2.5 font-mono text-warn">
                      {r.daysQuiet}
                    </td>
                  )}
                  <td className="px-4 py-2.5">
                    <div className="flex gap-2">
                      <form action={addToContacts}>
                        <input
                          type="hidden"
                          name="nNumber"
                          value={r.nNumber}
                        />
                        <button
                          type="submit"
                          className="rounded border border-line bg-panel2 px-2 py-1 text-[11px] text-mut hover:text-ink hover:border-acc/40 transition-colors"
                          title="Add owner to contacts"
                        >
                          + Contact
                        </button>
                      </form>
                      <form action={addToWatch}>
                        <input
                          type="hidden"
                          name="nNumber"
                          value={r.nNumber}
                        />
                        <button
                          type="submit"
                          className="rounded border border-line bg-panel2 px-2 py-1 text-[11px] text-mut hover:text-ink hover:border-acc/40 transition-colors"
                          title="Add to watchlist"
                        >
                          ◉ Watch
                        </button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4 text-xs text-dim font-mono">
        try:{" "}
        {(
          [
            ["GULFSTREAM in the air", "/intel?mode=active&make=GULFSTREAM"],
            ["Texas jets flying now", "/intel?mode=active&state=TX"],
            [
              "Cessna owners gone quiet",
              "/intel?mode=quiet&make=CESSNA&quietDays=1",
            ],
          ] as const
        ).map(([label, href], i) => (
          <span key={href}>
            {i > 0 && " · "}
            <Link href={href} className="text-acc hover:text-acc2">
              {label}
            </Link>
          </span>
        ))}
      </div>
    </div>
  );
}
