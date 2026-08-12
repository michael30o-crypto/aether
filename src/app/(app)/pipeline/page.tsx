import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { moveDeal, setDealValue } from "./actions";
import { STAGES } from "./stages";

export const dynamic = "force-dynamic";

const STAGE_LABEL: Record<string, string> = {
  lead: "Lead",
  qualified: "Qualified",
  offer: "Offer",
  diligence: "Diligence",
  closing: "Closing",
};

function fmtUsd(v: number | null) {
  if (v == null) return null;
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `$${Math.round(v / 1_000)}K`;
  return `$${v}`;
}

function daysSince(d: Date) {
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86_400_000));
}

export default async function Pipeline() {
  const deals = await db
    .select({
      id: schema.deals.id,
      title: schema.deals.title,
      aircraft: schema.deals.aircraft,
      stage: schema.deals.stage,
      valueUsd: schema.deals.valueUsd,
      updatedAt: schema.deals.updatedAt,
      contactName: schema.contacts.name,
      contactNNumber: schema.contacts.registryNNumber,
    })
    .from(schema.deals)
    .leftJoin(schema.contacts, eq(schema.deals.contactId, schema.contacts.id))
    .orderBy(desc(schema.deals.updatedAt));

  const totalValue = deals.reduce((s, d) => s + (d.valueUsd ?? 0), 0);

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Pipeline</h1>
        <span className="text-xs text-dim font-mono">
          {deals.length} deals{totalValue > 0 ? ` · ${fmtUsd(totalValue)} in play` : ""}
        </span>
      </div>

      {deals.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel p-8 max-w-xl text-sm text-mut leading-relaxed">
          <div className="text-[11px] uppercase tracking-wider text-acc mb-3 font-mono">
            Module 04 — Deal pipeline
          </div>
          No deals yet. The flow: find an owner in{" "}
          <Link href="/intel" className="text-acc hover:text-acc2">
            Intelligence
          </Link>{" "}
          or the{" "}
          <Link href="/registry" className="text-acc hover:text-acc2">
            registry
          </Link>
          , promote them with + Contact, then open a deal from{" "}
          <Link href="/contacts" className="text-acc hover:text-acc2">
            Contacts
          </Link>{" "}
          with + Deal. Every deal stays linked to the verified aircraft and
          owner it came from.
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-3 items-start">
          {STAGES.map((stage) => {
            const col = deals.filter((d) => d.stage === stage);
            const colValue = col.reduce((s, d) => s + (d.valueUsd ?? 0), 0);
            return (
              <div key={stage} className="rounded-lg border border-line bg-bg2">
                <div className="px-3 py-2.5 border-b border-line flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-wider text-mut font-mono">
                    {STAGE_LABEL[stage]}
                  </span>
                  <span className="text-[11px] text-dim font-mono">
                    {col.length}
                    {colValue > 0 ? ` · ${fmtUsd(colValue)}` : ""}
                  </span>
                </div>
                <div className="p-2 flex flex-col gap-2 min-h-16">
                  {col.map((d) => {
                    const idx = STAGES.indexOf(stage);
                    return (
                      <div
                        key={d.id}
                        className="rounded border border-line bg-panel p-3"
                      >
                        <div className="text-sm text-ink leading-snug">
                          {d.title}
                          {daysSince(d.updatedAt) > 7 && d.stage !== "closing" && (
                            <span className="ml-2 rounded border border-warn/40 px-1.5 py-px text-[9px] font-mono text-warn align-middle">
                              STALE
                            </span>
                          )}
                        </div>
                        {d.aircraft && (
                          <div className="text-[11px] text-mut mt-1 leading-snug">
                            {d.aircraft}
                          </div>
                        )}
                        <div className="flex items-center justify-between mt-2">
                          <form action={setDealValue} className="flex">
                            <input type="hidden" name="dealId" value={d.id} />
                            <input
                              name="valueUsd"
                              defaultValue={d.valueUsd ?? ""}
                              placeholder="$"
                              className="w-20 rounded border border-line bg-panel2 px-1.5 py-0.5 text-[11px] font-mono text-ink placeholder:text-dim focus:border-acc/60 focus:outline-none"
                              title="Estimated value (USD) — press Enter"
                            />
                          </form>
                          <span className="text-[10px] text-dim font-mono">
                            {daysSince(d.updatedAt)}d
                          </span>
                        </div>
                        <div className="flex justify-between mt-2">
                          {idx > 0 ? (
                            <form action={moveDeal}>
                              <input type="hidden" name="dealId" value={d.id} />
                              <input
                                type="hidden"
                                name="stage"
                                value={STAGES[idx - 1]}
                              />
                              <button
                                type="submit"
                                className="rounded border border-line bg-panel2 px-2 py-0.5 text-[11px] text-mut hover:text-ink transition-colors"
                                title={`Back to ${STAGE_LABEL[STAGES[idx - 1]]}`}
                              >
                                ◀
                              </button>
                            </form>
                          ) : (
                            <span />
                          )}
                          {idx < STAGES.length - 1 && (
                            <form action={moveDeal}>
                              <input type="hidden" name="dealId" value={d.id} />
                              <input
                                type="hidden"
                                name="stage"
                                value={STAGES[idx + 1]}
                              />
                              <button
                                type="submit"
                                className="rounded border border-acc/40 bg-acc/10 px-2 py-0.5 text-[11px] text-acc2 hover:bg-acc/20 transition-colors"
                                title={`Advance to ${STAGE_LABEL[STAGES[idx + 1]]}`}
                              >
                                ▶
                              </button>
                            </form>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
