import Link from "next/link";
import { ArrowUpRight, ChevronDown, ListChecks, Plus } from "lucide-react";
import { requireSession } from "@/lib/session";
import { buildDailyBrief, prospectStats, recentCalls } from "@/lib/prospecting";
import { ActionForm } from "@/components/Feedback";
import LogCall from "@/components/LogCall";
import { addToContacts } from "../registry/actions";
import { createDeal } from "../pipeline/actions";
import { advanceStep } from "../sequences/actions";

export default async function QueueView({ task }: { task?: string }) {
  const { org } = await requireSession();
  const [{ queue, upcoming }, stats, called] = await Promise.all([
    buildDailyBrief(org.id), prospectStats(org.id), recentCalls(org.id),
  ]);
  return (
    <div className="stack">
      {queue.length ? (
        <section className="surface">
          <div className="panel-heading">
            <h2>Today’s work <span className="count">{queue.length}</span></h2>
            <span className="hint">{stats.callsToday} {stats.callsToday === 1 ? "call" : "calls"} today</span>
          </div>
          {queue.map((q, index) => (
            <details key={q.contactId ?? q.nNumber} className="task" id={`task-${q.contactId ?? q.nNumber}`}
              open={task === (q.contactId ?? q.nNumber)}>
              <summary>
                <span className="muted font-mono">{String(index + 1).padStart(2, "0")}</span>
                <span><strong>{q.name}</strong><small>{q.reason}</small></span>
                <span className={`badge ${q.priority === "FOLLOW-UP" ? "attention" : ""}`}>{q.label}</span>
                <ChevronDown />
              </summary>
              <div className="pad">
                <div className="actions">
                  {q.location && <span className="hint">{q.location}</span>}
                  {q.nNumber && <Link href={`/registry/N${q.nNumber}`} className="text-link">N{q.nNumber} <ArrowUpRight /></Link>}
                  {q.contactId && <Link className="secondary-button" href={`/contacts?person=${q.contactId}#person`}>Contact details</Link>}
                  {q.contactId ? <ActionForm action={createDeal}>
                    <input type="hidden" name="contactId" value={q.contactId} />
                    <button className="secondary-button"><Plus />Open deal</button>
                  </ActionForm> : <ActionForm action={addToContacts}>
                    <input type="hidden" name="nNumber" value={q.nNumber ?? ""} />
                    <button className="primary-button">Add owner to contacts</button>
                  </ActionForm>}
                </div>
                {q.lastCall && <p className="hint mt-3">Last call: {q.lastCall.at.toISOString().slice(0, 10)} · {q.lastCall.outcome}
                  {q.lastCall.note && ` · ${q.lastCall.note}`}</p>}
                {q.seq && <div className="script">
                  <strong>{q.seq.kind === "call" ? "Call script" : `${q.seq.kind} draft · send manually`}</strong>
                  <p>{q.seq.rendered || "No template saved."}</p>
                  {q.seq.kind !== "call" ? (
                    <ActionForm action={advanceStep}>
                      <input type="hidden" name="enrollmentId" value={q.seq.enrollmentId} />
                      <input type="hidden" name="stepNo" value={q.seq.stepNo} />
                      <button className="primary-button">Mark sent</button>
                    </ActionForm>
                  ) : <p className="hint">Logging the call completes this step.</p>}
                </div>}
                {q.contactId && <LogCall contactId={q.contactId} tail={q.nNumber} />}
              </div>
            </details>
          ))}
        </section>
      ) : (
        <section className="surface empty">
          <ListChecks /><h2>You’re caught up</h2>
          <p>New contacts, scheduled follow-ups and due outreach steps appear here.</p>
          <Link href="/contacts" className="primary-button">View contacts</Link>
        </section>
      )}
      {!!upcoming.length && <section className="surface">
        <div className="panel-heading">
          <h2>Upcoming calls <span className="count">{upcoming.length}</span></h2>
          <span className="hint">Due at 09:00 UTC</span>
        </div>
        <ul className="upcoming">
          {upcoming.map(call => <li key={call.contactId}>
            <Link href={`/contacts?person=${call.contactId}#person`} prefetch={false}>
              <span>{call.name}</span><time>{call.at.toISOString().slice(0, 10)}</time><ArrowUpRight size={16} />
            </Link>
          </li>)}
        </ul>
      </section>}
      {!!called.length && <section className="surface">
        <div className="panel-heading"><h2>Recent calls</h2><span className="hint">{stats.connectedTotal} connected overall</span></div>
        <table className="records" aria-label="Recent calls">
          <thead><tr><th>Contact</th><th>Outcome</th><th>Call date</th><th>Note</th><th>Follow-up</th></tr></thead>
          <tbody>{called.map(call => <tr key={call.id}>
            <td>{call.contactName}</td>
            <td data-label="Outcome">{call.outcome}</td>
            <td data-label="Call date">{call.createdAt.toISOString().slice(0, 10)}</td>
            <td data-label="Note">{call.note ?? "—"}</td>
            <td data-label="Follow-up">{call.followUpAt?.toISOString().slice(0, 10) ?? "—"}</td>
          </tr>)}</tbody>
        </table>
      </section>}
    </div>
  );
}
