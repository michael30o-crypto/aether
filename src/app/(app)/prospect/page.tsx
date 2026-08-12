import Link from "next/link";
import { db, schema } from "@/db";
import { buildCallQueue, prospectStats, recentCalls } from "@/lib/prospecting";
import { addToContacts } from "../registry/actions";
import { createDeal } from "../pipeline/actions";
import { advanceStep } from "../sequences/actions";
import { logCall } from "./actions";

export const dynamic = "force-dynamic";

const PRIORITY_STYLE: Record<string, string> = {
  "FOLLOW-UP": "text-acc border-acc/40",
  SEQUENCE: "text-acc2 border-acc/30",
  "GONE QUIET": "text-bad border-bad/40",
  SLOWING: "text-warn border-warn/40",
  "FIRST TOUCH": "text-mut border-line",
};

export default async function Prospect() {
  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  const [queue, stats, called] = await Promise.all([
    buildCallQueue(org.id),
    prospectStats(org.id),
    recentCalls(org.id),
  ]);

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold">Prospecting</h1>
          <p className="text-xs text-mut mt-1">
            the call queue · ranked by signal, not by guesswork
          </p>
        </div>
        <span className="text-xs text-dim font-mono">
          {queue.length} in queue · {stats.callsToday} calls today ·{" "}
          {stats.followUpsSet} follow-ups scheduled · {stats.connectedTotal}{" "}
          connected all-time
        </span>
      </div>

      {queue.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel p-8 max-w-xl text-sm text-mut leading-relaxed">
          <div className="text-[11px] uppercase tracking-wider text-acc mb-3 font-mono">
            Module 05 — Prospecting
          </div>
          Queue is empty. It fills from three places: aircraft on the{" "}
          <Link href="/signals" className="text-acc hover:text-acc2">
            watchlist
          </Link>{" "}
          that go quiet, verified{" "}
          <Link href="/contacts" className="text-acc hover:text-acc2">
            contacts
          </Link>{" "}
          you have never called, and follow-ups you promise when logging calls.
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["#", "Priority", "Who", "Why now", "Aircraft", "Last call", "Log outcome", ""].map(
                  (h, i) => (
                    <th key={i} className="px-3 py-3 font-medium">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {queue.map((q, i) => (
                <tr
                  key={q.contactId ?? `n-${q.nNumber}`}
                  className="border-b border-line/50 hover:bg-panel2 align-top"
                >
                  <td className="px-3 py-3 font-mono text-dim text-xs">{i + 1}</td>
                  <td className="px-3 py-3">
                    <span
                      className={`rounded border px-2 py-0.5 text-[10px] font-mono whitespace-nowrap ${PRIORITY_STYLE[q.priority]}`}
                    >
                      {q.priority}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <div className="text-ink leading-snug">{q.name}</div>
                    {q.location && (
                      <div className="text-[11px] text-dim mt-0.5">{q.location}</div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-mut text-xs max-w-56 leading-snug">
                    {q.reason}
                    {q.seq && (
                      <details className="mt-1.5">
                        <summary className="cursor-pointer text-acc hover:text-acc2 text-[11px]">
                          {q.seq.kind === "call" ? "call script" : `${q.seq.kind} draft`} ▾
                        </summary>
                        <pre className="mt-1.5 whitespace-pre-wrap rounded border border-line bg-panel2 p-2 text-[11px] leading-relaxed text-ink font-sans">
                          {q.seq.rendered || "(no template)"}
                        </pre>
                        {q.seq.kind !== "call" && (
                          <form action={advanceStep} className="mt-1.5">
                            <input
                              type="hidden"
                              name="enrollmentId"
                              value={q.seq.enrollmentId}
                            />
                            <button
                              type="submit"
                              className="rounded border border-good/40 px-2 py-0.5 text-[11px] text-good hover:bg-good/10 transition-colors"
                            >
                              ✓ Mark sent
                            </button>
                          </form>
                        )}
                        {q.seq.kind === "call" && (
                          <div className="mt-1 text-[10px] text-dim">
                            logging the call below completes this step
                          </div>
                        )}
                      </details>
                    )}
                  </td>
                  <td className="px-3 py-3 text-mut text-xs max-w-48 leading-snug">
                    {q.nNumber ? (
                      <a
                        href={`/registry/N${q.nNumber}`}
                        className="text-acc hover:text-acc2"
                      >
                        {q.aircraft ?? `N${q.nNumber}`}
                      </a>
                    ) : (
                      q.aircraft ?? "—"
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    {q.lastCall ? (
                      <div>
                        <span className="font-mono text-mut">{q.lastCall.outcome}</span>
                        <div className="text-dim mt-0.5">
                          {q.lastCall.at.toISOString().slice(0, 10)}
                          {q.lastCall.note ? ` · ${q.lastCall.note}` : ""}
                        </div>
                      </div>
                    ) : (
                      <span className="text-dim">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {q.contactId ? (
                      <form action={logCall} className="flex items-center gap-1.5">
                        <input type="hidden" name="contactId" value={q.contactId} />
                        <select
                          name="outcome"
                          defaultValue=""
                          required
                          className="rounded border border-line bg-panel2 px-1.5 py-1 text-[11px] text-ink focus:border-acc/60 focus:outline-none"
                        >
                          <option value="" disabled>
                            outcome…
                          </option>
                          <option value="connected">connected</option>
                          <option value="voicemail">voicemail</option>
                          <option value="no-answer">no answer</option>
                          <option value="not-interested">not interested</option>
                        </select>
                        <input
                          name="followUp"
                          type="date"
                          title="Schedule a follow-up (optional)"
                          className="rounded border border-line bg-panel2 px-1.5 py-0.5 text-[11px] font-mono text-mut focus:border-acc/60 focus:outline-none"
                        />
                        <input
                          name="note"
                          placeholder="note"
                          className="w-24 rounded border border-line bg-panel2 px-1.5 py-1 text-[11px] text-ink placeholder:text-dim focus:border-acc/60 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded border border-line bg-panel2 px-2 py-1 text-[11px] text-mut hover:text-ink hover:border-acc/40 transition-colors whitespace-nowrap"
                        >
                          ✓ Log
                        </button>
                      </form>
                    ) : (
                      <form action={addToContacts}>
                        <input type="hidden" name="nNumber" value={q.nNumber ?? ""} />
                        <button
                          type="submit"
                          className="rounded border border-line bg-panel2 px-2 py-1 text-[11px] text-mut hover:text-ink hover:border-acc/40 transition-colors whitespace-nowrap"
                          title="Promote the FAA-verified owner to contacts first"
                        >
                          + Contact
                        </button>
                      </form>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {q.contactId && (
                      <form action={createDeal}>
                        <input type="hidden" name="contactId" value={q.contactId} />
                        <button
                          type="submit"
                          className="rounded border border-line bg-panel2 px-2 py-1 text-[11px] text-mut hover:text-ink hover:border-acc/40 transition-colors whitespace-nowrap"
                          title="Open a deal with this contact"
                        >
                          + Deal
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

      {called.length > 0 && (
        <div className="mt-8">
          <div className="text-[11px] uppercase tracking-wider text-mut font-mono mb-2">
            Recently called · drops out of the queue until a signal or follow-up brings them back
          </div>
          <div className="rounded-lg border border-line bg-panel overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {called.map((c) => (
                  <tr key={c.id} className="border-b border-line/50 last:border-b-0">
                    <td className="px-4 py-2 text-ink">{c.contactName}</td>
                    <td className="px-4 py-2 font-mono text-xs text-mut">{c.outcome}</td>
                    <td className="px-4 py-2 text-xs text-dim">
                      {c.createdAt.toISOString().slice(0, 10)}
                      {c.note ? ` · ${c.note}` : ""}
                    </td>
                    <td className="px-4 py-2 text-xs font-mono text-dim">
                      {c.followUpAt
                        ? `follow-up ${c.followUpAt.toISOString().slice(0, 10)}`
                        : "no follow-up set"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
