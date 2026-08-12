import Link from "next/link";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { computeSignals, fleetStats, syncFlights } from "@/lib/flight-sync";
import { addToContacts } from "../registry/actions";

export const dynamic = "force-dynamic";

async function syncNow() {
  "use server";
  await syncFlights();
  revalidatePath("/signals");
}

const SIGNAL_STYLE: Record<string, string> = {
  "GONE QUIET": "border-warn/50 bg-warn/10 text-warn",
  SLOWING: "border-acc/50 bg-acc/10 text-acc2",
  ACTIVE: "border-good/50 bg-good/10 text-good",
  "NO DATA": "border-line bg-panel2 text-dim",
};

export default async function Signals() {
  const [org] = await db.select().from(schema.organizations).limit(1);
  const signals = org ? await computeSignals(org.id) : [];
  const fleet = await fleetStats();
  const quiet = signals.filter((s) => s.signal === "GONE QUIET").length;

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Signals</h1>
        <span className="text-xs text-dim font-mono">
          ADS-B flight activity · utilization drop-off = seller signal
        </span>
      </div>

      <div className="flex items-center gap-4 mb-6">
        <form action={syncNow}>
          <button
            type="submit"
            className="rounded border border-acc/40 bg-acc/10 px-4 py-2 text-sm text-acc2 hover:bg-acc/20 transition-colors"
          >
            ◉ Sync full sky
          </button>
        </form>
        <span className="text-xs text-mut font-mono">
          fleet radar: {fleet.seenTotal.toLocaleString()} registry aircraft
          tracked · {fleet.seen24h.toLocaleString()} seen in 24h · watchlist:{" "}
          {signals.length} ({quiet} gone quiet)
        </span>
        {!process.env.OPENSKY_CLIENT_ID && (
          <span className="text-xs text-dim font-mono">
            live tracking only — add OpenSky creds to .env.local for 30-day
            history backfill
          </span>
        )}
      </div>

      {signals.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel p-8 max-w-xl text-sm text-mut leading-relaxed">
          <div className="text-[11px] uppercase tracking-wider text-acc mb-3 font-mono">
            Module 02 — Flight activity signals
          </div>
          A jet that flew 40 hours a month and then goes silent is the
          strongest &quot;owner may be ready to sell&quot; signal in the
          business. Watch airframes from the{" "}
          <Link href="/registry" className="text-acc hover:text-acc2">
            registry
          </Link>{" "}
          (◉ Watch) and every sync builds their utilization history from live
          ADS-B data.
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Aircraft", "Tail", "ICAO24", "Last seen", "Activity 30d", "Days quiet", "Signal", ""].map(
                  (h) => (
                    <th key={h} className="px-4 py-3 font-medium">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {signals
                .sort((a, b) => (b.daysQuiet ?? -1) - (a.daysQuiet ?? -1))
                .map((s) => (
                  <tr key={s.watchId} className="border-b border-line/50 hover:bg-panel2">
                    <td className="px-4 py-2.5">{s.label ?? "—"}</td>
                    <td className="px-4 py-2.5 font-mono">
                      {/* FAA N-number suffixes start with a digit; foreign
                          registrations (G-EGVA, VP-CML…) start with a letter. */}
                      {/^[1-9]/.test(s.nNumber) ? (
                        <a
                          href={`/registry/N${s.nNumber}`}
                          className="text-acc hover:text-acc2 underline decoration-acc/30 underline-offset-2"
                        >
                          N{s.nNumber}
                        </a>
                      ) : (
                        <span className="text-acc2">{s.nNumber}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-dim">{s.icao24}</td>
                    <td className="px-4 py-2.5 font-mono text-mut">
                      {s.lastSeen ? s.lastSeen.toISOString().slice(0, 16).replace("T", " ") : "—"}
                    </td>
                    <td className="px-4 py-2.5 text-mut">{s.activity30d}</td>
                    <td className="px-4 py-2.5 font-mono text-mut">{s.daysQuiet ?? "—"}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded border px-2 py-0.5 text-xs font-mono ${SIGNAL_STYLE[s.signal]}`}
                      >
                        {s.signal}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      {s.signal === "GONE QUIET" && /^[1-9]/.test(s.nNumber) && (
                        <form action={addToContacts}>
                          <input type="hidden" name="nNumber" value={s.nNumber} />
                          <button
                            type="submit"
                            className="rounded border border-good/40 px-2.5 py-1 text-xs text-good hover:bg-good/10 transition-colors"
                          >
                            + Call owner
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
