import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { ArrowUpRight, Columns3, List, Plus } from "lucide-react";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { usd } from "@/lib/money";
import PageHeader from "@/components/PageHeader";
import { ActionForm } from "@/components/Feedback";
import { STAGES, stageLabels } from "./stages";
import { moveDeal, setDealValue } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pipeline" };

export default async function Pipeline({ searchParams }: { searchParams: Promise<{ view?: string; stage?: string }> }) {
  const { org } = await requireSession();
  const { stage, view } = await searchParams;
  const filter = STAGES.find(s => s === stage);
  const list = view === "list" || filter != null;
  const d = schema.deals;
  const c = schema.contacts;
  const deals = await db.select({
    id: d.id, title: d.title, aircraft: d.aircraft, value: d.valueUsd, stage: d.stage,
    updated: d.updatedAt, contact: c.id, tail: c.registryNNumber,
  }).from(d).leftJoin(c, and(eq(c.id, d.contactId), eq(c.organizationId, org.id)))
    .where(eq(d.organizationId, org.id)).orderBy(desc(d.updatedAt));
  const total = deals.reduce((sum, item) => sum + (item.value ?? 0), 0);
  const today = new Date();
  return (
    <div>
      <PageHeader title="Pipeline" description={`${deals.length} active · ${usd(total, true)} in recorded deal values`}
        actions={<Link className="primary-button" href="/contacts"><Plus />Deal from contact</Link>} />
      {!deals.length ? (
        <section className="empty surface">
          <Columns3 /><h2>Open your first deal</h2>
          <p>Choose a contact and select Open deal. You can record the amount and move it through the five stages here.</p>
          <Link className="primary-button" href="/contacts">Choose contact <ArrowUpRight /></Link>
        </section>
      ) : (
        <>
          <div className="toolbar">
            <Link href="/pipeline" className="secondary-button board-view" aria-current={!list ? "page" : undefined}><Columns3 />Board</Link>
            <Link href="/pipeline?view=list" className="secondary-button" aria-current={list && !filter ? "page" : undefined}><List />All deals</Link>
            {STAGES.map(s => <Link key={s} className="secondary-button" href={`/pipeline?view=list&stage=${s}`}
              aria-current={filter === s ? "page" : undefined}>{stageLabels[s]}</Link>)}
          </div>
          <div className={`deal-board${list ? " list-mode" : ""}`}>
            {STAGES.filter(s => !filter || filter === s).map(s => {
              const items = deals.filter(item => item.stage === s);
              const subtotal = items.reduce((sum, row) => sum + (row.value ?? 0), 0);
              return (
                <section className="deal-column" key={s}>
                  <div className="between"><h2>{stageLabels[s]} <span className="count">{items.length}</span></h2>
                    <span className="price">{subtotal ? usd(subtotal) : "—"}</span>
                  </div>
                  {items.length === 0 && <p className="hint">No deals in this stage.</p>}
                  {items.map(item => {
                    const age = Math.max(0, Math.floor((today.getTime() - item.updated.getTime()) / 86_400_000));
                    return (
                      <article className="deal-card surface" id={`deal-${item.id}`} key={item.id}>
                        <div>
                          <h3>{item.contact ? <Link href={`/contacts?person=${item.contact}#person`}>{item.title}</Link> : item.title}</h3>
                          {item.tail ? <Link className="text-link" href={`/registry/N${item.tail}`}>N{item.tail} <ArrowUpRight /></Link>
                            : item.aircraft && <div className="hint">{item.aircraft}</div>}
                          <p className={`hint ${age > 7 && s !== "closing" ? "text-warn" : ""}`}>Updated {age ? `${age}d ago` : "today"}</p>
                        </div>
                        <strong className="deal-value">{item.value != null ? usd(item.value, true) : "Value not set"}</strong>
                        <details>
                          <summary className="secondary-button">Edit deal</summary>
                          <ActionForm action={moveDeal} className="field-stack">
                            <input type="hidden" name="dealId" value={item.id} />
                            <label>Stage<select name="stage" defaultValue={s}>
                              {STAGES.map(next => <option value={next} key={next}>{stageLabels[next]}</option>)}
                            </select></label>
                            <button className="primary-button">Move deal</button>
                          </ActionForm>
                          <ActionForm key={item.value} action={setDealValue} className="field-stack">
                            <input type="hidden" name="dealId" value={item.id} />
                            <label>Value (USD)<input name="valueUsd" defaultValue={item.value ?? ""} placeholder="$5.2M" /></label>
                            <button className="secondary-button">Save value</button>
                          </ActionForm>
                          <Link className="text-link" href={`/closing?tab=esign&deal=${item.id}`}>Deal room <ArrowUpRight /></Link>
                        </details>
                      </article>
                    );
                  })}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
