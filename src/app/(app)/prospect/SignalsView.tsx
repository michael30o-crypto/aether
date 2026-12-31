import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { RefreshCw } from "lucide-react";
import { db, schema } from "@/db";
import { ActionForm } from "@/components/Feedback";
import { requireSession } from "@/lib/session";
import { takeSlot } from "@/lib/limits";
import { dataMode, observationSource } from "@/lib/data-mode";
import { computeSignals, fleetStats, syncFlights } from "@/lib/flight-sync";
import { describeSignal, observationDate, tailLabel } from "@/lib/signals";
import { addToContacts, removeWatch } from "../registry/actions";

async function syncNow() {
  "use server";
  const { user } = await requireSession();
  if (dataMode() !== "opensky") return { error: "Flight syncing is disabled." };
  if (user.role !== "owner" && user.role !== "admin") return { error: "Ask a manager to refresh the feed." };
  if (!(await takeSlot("sync", "flight-feed", 1, 300))) return { error: "A refresh was requested recently. Try again in five minutes." };
  let result;
  try {
    result = await syncFlights();
  } catch (error) {
    console.error("[manual-sync] failed", error instanceof Error ? error.name : "Unknown error");
    revalidatePath("/prospect");
    revalidatePath("/");
    return { error: "Refresh not completed. Check the latest feed status and wait before retrying." };
  }
  revalidatePath("/prospect");
  revalidatePath("/");
  if (result.historyErrors) return { error: "Live observations saved. Some history could not be loaded. Check the feed and quota." };
  return { ok: "Flight observations refreshed." };
}

export default async function SignalsView() {
  const { org, user } = await requireSession();
  const mode = dataMode();
  const runs = schema.ingestRuns;
  const [signals, fleet, [latest]] = await Promise.all([
    computeSignals(org.id), fleetStats(),
    db.select({ status: runs.status, startedAt: runs.startedAt }).from(runs)
      .where(eq(runs.source, "flight-sync")).orderBy(desc(runs.startedAt)).limit(1),
  ]);
  return (
    <div className="stack">
      <div className="surface pad between">
        <div>
          <h2>{observationSource()}</h2>
          {mode === "registry" ? <p className="hint">You can still watch aircraft and match them with buyers.</p>
            : <p className="hint">{fleet.seen24h.toLocaleString()} aircraft observed in 24h · {fleet.seenTotal.toLocaleString()} all time</p>}
          {mode === "opensky" && <p className="hint">{latest ? `Last attempt: ${latest.status} · ${observationDate(latest.startedAt)}` : "No sync recorded."}</p>}
        </div>
        {mode === "opensky" && ["owner", "admin"].includes(user.role) && <ActionForm action={syncNow}>
          <button className="secondary-button"><RefreshCw />Refresh feed</button>
        </ActionForm>}
      </div>
      {!signals.length ? (
        <div className="surface empty">
          <h2>Your watchlist is empty</h2>
          <p>{mode === "registry" ? "Watch a registered aircraft to compare it with your buyers." : "Choose an aircraft with a transponder code to track its observed activity."}</p>
          <Link href="/registry" className="primary-button">Browse aircraft</Link>
        </div>
      ) : (
        <section className="surface">
          <div className="panel-heading"><h2>Watching {signals.length} aircraft</h2>{mode !== "registry" && <span className="hint">Longest gaps first</span>}</div>
          {signals.sort((a,b) => (b.daysQuiet ?? -1) - (a.daysQuiet ?? -1)).map(row => {
            const status = describeSignal(row);
            return (
              <article className="match-row" key={row.watchId} id={`watch-${row.watchId}`}>
                <div className="between">
                  <div>
                    {row.usRegistration ? <Link href={`/registry/N${row.nNumber}`} className="text-link">{tailLabel(row)}</Link>
                      : <Link className="text-link" href={`/registry?q=${encodeURIComponent(row.icao24 ?? row.nNumber)}`} prefetch={false}>{tailLabel(row)}</Link>}
                    <p>{row.label}{row.icao24 && <> · <span className="font-mono">{row.icao24}</span></>}</p>
                  </div>
                  <span className={`badge ${status.tone}`}>{mode === "registry" || !row.icao24 ? "Watching" : status.label}</span>
                </div>
                {mode !== "registry" && row.icao24 && <p className="hint">{observationSource()} · {observationDate(row.lastSeen)} · {row.activity30d} sessions in 30 days · Confidence: {status.confidence}</p>}
                <div className="between">
                  <p>{mode === "registry" || !row.icao24 ? "Review the registration and any buyer matches." : status.action}</p>
                  <div className="actions">
                    {row.usRegistration && row.owner && <ActionForm action={addToContacts}>
                      <input type="hidden" name="nNumber" value={row.nNumber} />
                      <button className="secondary-button">Add owner</button>
                    </ActionForm>}
                    <ActionForm action={removeWatch} confirm={`Stop watching ${tailLabel(row)}?`}>
                      <input type="hidden" name="id" value={row.watchId} />
                      <button className="danger">Stop watching</button>
                    </ActionForm>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
