import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { sequenceOverview } from "@/lib/sequences";
import { enroll, stopSequence } from "./actions";
import PageHeader from "@/components/PageHeader";
import { ActionForm } from "@/components/Feedback";
import Link from "next/link";

export const dynamic = "force-dynamic";

export const metadata = { title: "Outreach" };

const STATUS_STYLE: Record<string, string> = {
  active: "text-good",
  done: "text-acc",
  stopped: "text-dim",
};

export default async function Sequences() {
  const { org } = await requireSession();
  const { seqs, steps, enrollments } = await sequenceOverview(org.id);
  const contacts = await db
    .select({ id: schema.contacts.id, name: schema.contacts.name })
    .from(schema.contacts)
    .where(eq(schema.contacts.organizationId, org.id))
    .orderBy(schema.contacts.name);

  const stepsBySeq = new Map<string, typeof steps>();
  for (const s of steps) {
    const list = stepsBySeq.get(s.sequenceId) ?? [];
    list.push(s);
    stepsBySeq.set(s.sequenceId, list);
  }

  return (
    <div>
      <PageHeader
        title="Outreach"
        description="Schedule calls and prepare drafts. You send each message yourself."
        actions={<Link className="secondary-button" href="/prospect">Open daily brief</Link>}
      />

      {seqs.length === 0 && (
        <div className="rounded-lg border border-line bg-panel px-6 py-10 text-center text-sm text-mut">
          No playbooks are available in this workspace. Contact your administrator.
        </div>
      )}

      {/* Playbooks */}
      <div className="sequence-playbooks">
        {seqs.map((s) => (
          <div key={s.id} className="surface">
            <div className="panel-heading">
              <h2>{s.name}</h2>
              <p className="hint">{s.description}</p>
            </div>
            <ol className="pad">
              {(stepsBySeq.get(s.id) ?? []).map((st) => (
                <li key={st.id}>
                  <details>
                    <summary>{st.stepNo}. <span className="capitalize">{st.kind}</span>
                      <span className="hint">{st.daysAfter > 0 ? ` +${st.daysAfter}d` : " · on enrollment"}</span>
                    </summary>
                    <p className="note">{st.template || "No template saved."}</p>
                  </details>
                </li>
              ))}
            </ol>
            {/* Enroll into this sequence */}
            {contacts.length > 0 ? (
              <ActionForm action={enroll} className="field-stack pad border-t border-line" reset>
                <input type="hidden" name="sequenceId" value={s.id} />
                <select
                  name="contactId"
                  aria-label={`Contact for ${s.name}`}
                  required
                  defaultValue=""
                  className="min-w-0 flex-1 rounded border border-line bg-panel2 px-2 py-1.5 text-xs text-ink focus:border-acc/60 focus:outline-none"
                >
                  <option value="" disabled>
                    Choose contact
                  </option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="primary-button"
                >
                  Enroll
                </button>
              </ActionForm>
            ) : <Link className="secondary-button m-4" href="/contacts">Add a contact</Link>}
          </div>
        ))}
      </div>

      {/* Enrollments */}
      <div className="rounded-lg border border-line bg-panel">
        <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
          Enrollments
        </div>
        {enrollments.length === 0 ? (
          <div className="px-4 py-6 text-sm text-dim">
            Select a contact on a playbook to schedule the first step.
          </div>
        ) : (
          <div className="data-scroll">
          <table className="records" aria-label="Enrollments">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Contact", "Sequence", "Step", "Next due", "Status", ""].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {enrollments.map((e) => {
                const seq = seqs.find((s) => s.id === e.sequenceId);
                const total = stepsBySeq.get(e.sequenceId)?.length ?? 0;
                return (
                  <tr key={e.id} className="border-b border-line/50 hover:bg-panel2">
                    <td className="px-4 py-2.5">{e.contactName}</td>
                    <td data-label="Sequence" className="px-4 py-2.5 text-mut">{seq?.name ?? "—"}</td>
                    <td data-label="Step" className="px-4 py-2.5 font-mono text-mut">
                      {e.status === "done" ? total : e.currentStep}/{total}
                    </td>
                    <td data-label="Next due" className="px-4 py-2.5 font-mono text-dim">
                      {e.status === "active"
                        ? e.nextDueAt.toISOString().slice(0, 10)
                        : "—"}
                    </td>
                    <td
                      data-label="Status"
                      className={`px-4 py-2.5 font-mono text-xs ${STATUS_STYLE[e.status] ?? "text-mut"}`}
                    >
                      {e.status.toUpperCase()}
                    </td>
                    <td className="px-4 py-2.5">
                      {e.status === "active" && (
                        <ActionForm action={stopSequence} confirm={`Stop outreach to ${e.contactName}?`}>
                          <input type="hidden" name="enrollmentId" value={e.id} />
                          <button
                            type="submit"
                            className="rounded border border-bad/30 px-2.5 py-1 text-xs text-bad hover:bg-bad/10 transition-colors"
                          >
                            Stop
                          </button>
                        </ActionForm>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>

      <p className="mt-4 text-[11px] text-dim">
        Time between steps starts when the previous step is completed. Logging a call completes due call steps.
      </p>
    </div>
  );
}
