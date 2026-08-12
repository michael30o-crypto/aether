import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { sequenceOverview } from "@/lib/sequences";
import { enroll, stopSequence } from "./actions";

export const dynamic = "force-dynamic";

const KIND_ICON: Record<string, string> = { call: "☎", email: "✉", letter: "▤" };

const STATUS_STYLE: Record<string, string> = {
  active: "text-good",
  done: "text-acc",
  stopped: "text-dim",
};

export default async function Sequences() {
  const [org] = await db.select().from(schema.organizations).limit(1);
  const { seqs, steps, enrollments } = org
    ? await sequenceOverview(org.id)
    : { seqs: [], steps: [], enrollments: [] };
  const contacts = org
    ? await db
        .select({ id: schema.contacts.id, name: schema.contacts.name })
        .from(schema.contacts)
        .where(eq(schema.contacts.organizationId, org.id))
        .orderBy(schema.contacts.name)
    : [];

  const stepsBySeq = new Map<string, typeof steps>();
  for (const s of steps) {
    const list = stepsBySeq.get(s.sequenceId) ?? [];
    list.push(s);
    stepsBySeq.set(s.sequenceId, list);
  }

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Sequences</h1>
        <span className="text-xs text-dim font-mono">
          multi-touch playbooks · due steps show up in Prospecting
        </span>
      </div>

      {seqs.length === 0 && (
        <div className="rounded-lg border border-line bg-panel px-6 py-10 text-center text-sm text-mut">
          No playbooks seeded yet. Run:{" "}
          <span className="font-mono text-acc">npm run seed:sequences</span>
        </div>
      )}

      {/* Playbooks */}
      <div className="grid gap-4 lg:grid-cols-3 mb-8">
        {seqs.map((s) => (
          <div key={s.id} className="rounded-lg border border-line bg-panel">
            <div className="border-b border-line px-4 py-3">
              <div className="font-semibold">{s.name}</div>
              <div className="mt-1 text-xs text-mut leading-snug">{s.description}</div>
            </div>
            <ol className="px-4 py-3 space-y-2">
              {(stepsBySeq.get(s.id) ?? []).map((st) => (
                <li key={st.id} className="flex gap-2 text-xs">
                  <span className="font-mono text-dim shrink-0">
                    {st.stepNo}. {KIND_ICON[st.kind] ?? "·"} {st.kind}
                    {st.daysAfter > 0 ? ` +${st.daysAfter}d` : ""}
                  </span>
                  <span className="text-mut truncate">{st.template?.slice(0, 60)}…</span>
                </li>
              ))}
            </ol>
            {/* Enroll into this sequence */}
            {contacts.length > 0 && (
              <form action={enroll} className="flex gap-2 border-t border-line px-4 py-3">
                <input type="hidden" name="sequenceId" value={s.id} />
                <select
                  name="contactId"
                  required
                  defaultValue=""
                  className="min-w-0 flex-1 rounded border border-line bg-panel2 px-2 py-1.5 text-xs text-ink focus:border-acc/60 focus:outline-none"
                >
                  <option value="" disabled>
                    pick contact…
                  </option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="rounded border border-acc/40 bg-acc/10 px-3 py-1.5 text-xs text-acc2 hover:bg-acc/20 transition-colors"
                >
                  Enroll
                </button>
              </form>
            )}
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
            Nobody enrolled yet. Pick a contact on any playbook above — step 1
            appears in the Prospecting queue immediately.
          </div>
        ) : (
          <table className="w-full text-sm">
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
                    <td className="px-4 py-2.5 text-mut">{seq?.name ?? "—"}</td>
                    <td className="px-4 py-2.5 font-mono text-mut">
                      {e.status === "done" ? total : e.currentStep}/{total}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-dim">
                      {e.status === "active"
                        ? e.nextDueAt.toISOString().slice(0, 10)
                        : "—"}
                    </td>
                    <td
                      className={`px-4 py-2.5 font-mono text-xs ${STATUS_STYLE[e.status] ?? "text-mut"}`}
                    >
                      {e.status.toUpperCase()}
                    </td>
                    <td className="px-4 py-2.5">
                      {e.status === "active" && (
                        <form action={stopSequence}>
                          <input type="hidden" name="enrollmentId" value={e.id} />
                          <button
                            type="submit"
                            className="rounded border border-bad/30 px-2.5 py-1 text-xs text-bad hover:bg-bad/10 transition-colors"
                          >
                            Stop
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <p className="mt-4 text-[11px] text-dim">
        Email and letter steps are copy-ready drafts shown in the Prospecting
        queue — sending stays in your hands (no email account is connected).
        Call steps complete automatically when you log the call.
      </p>
    </div>
  );
}
