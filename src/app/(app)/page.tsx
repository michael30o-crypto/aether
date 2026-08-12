import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { buildCallQueue } from "@/lib/prospecting";
import { computeSignals } from "@/lib/flight-sync";

export const dynamic = "force-dynamic";

const STAGE_LABEL: Record<string, string> = {
  lead: "Lead",
  qualified: "Qualified",
  offer: "Offer",
  diligence: "Diligence",
  closing: "Closing",
};
const STAGE_ORDER = ["lead", "qualified", "offer", "diligence", "closing"];

function fmtUsd(n: number) {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${n}`;
}

async function getData() {
  try {
    const [org] = await db.select().from(schema.organizations).limit(1);
    if (!org) return null;

    const [deals, queue, signals, clientRows, callStats, fleet, lastRuns] =
      await Promise.all([
        db
          .select({
            stage: schema.deals.stage,
            n: sql<number>`count(*)::int`,
            value: sql<number>`coalesce(sum(${schema.deals.valueUsd}), 0)::bigint`,
          })
          .from(schema.deals)
          .where(eq(schema.deals.organizationId, org.id))
          .groupBy(schema.deals.stage),
        buildCallQueue(org.id),
        computeSignals(org.id),
        db
          .select({
            n: sql<number>`count(*) filter (where ${schema.clients.status} = 'active')::int`,
          })
          .from(schema.clients)
          .where(eq(schema.clients.organizationId, org.id)),
        db
          .select({
            callsWeek: sql<number>`count(*) filter (where ${schema.callLogs.createdAt} > now() - interval '7 days')::int`,
            callsToday: sql<number>`count(*) filter (where ${schema.callLogs.createdAt} > date_trunc('day', now()))::int`,
          })
          .from(schema.callLogs)
          .where(eq(schema.callLogs.organizationId, org.id)),
        db
          .select({
            aircraft: sql<number>`count(distinct ${schema.flightActivity.icao24})::int`,
            flights: sql<number>`count(*)::int`,
          })
          .from(schema.flightActivity),
        db
          .select()
          .from(schema.ingestRuns)
          .orderBy(desc(schema.ingestRuns.startedAt))
          .limit(5),
      ]);

    const [regs] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.faaRegistrations);
    const [world] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.worldAircraft);

    return {
      org,
      deals,
      queue,
      signals,
      activeClients: clientRows[0]?.n ?? 0,
      calls: callStats[0] ?? { callsWeek: 0, callsToday: 0 },
      fleet: fleet[0] ?? { aircraft: 0, flights: 0 },
      lastRuns,
      regs: regs.n,
      world: world.n,
    };
  } catch {
    return null;
  }
}

export default async function Dashboard() {
  const data = await getData();

  if (!data) {
    return (
      <div className="max-w-lg mx-auto mt-24 rounded-lg border border-line bg-panel p-8">
        <h1 className="font-mono text-acc mb-3">Database not initialized</h1>
        <ol className="text-sm text-mut space-y-2 list-decimal list-inside font-mono">
          <li>npm run db:push</li>
          <li>npm run db:seed</li>
          <li>npm run ingest:faa</li>
        </ol>
      </div>
    );
  }

  const pipelineValue = data.deals.reduce((s, d) => s + Number(d.value), 0);
  const pipelineCount = data.deals.reduce((s, d) => s + d.n, 0);
  const followUps = data.queue.filter((q) => q.priority === "FOLLOW-UP").length;
  const seqDue = data.queue.filter((q) => q.priority === "SEQUENCE").length;
  const quiet = data.signals.filter((s) => s.signal === "GONE QUIET").length;
  const slowing = data.signals.filter((s) => s.signal === "SLOWING").length;
  const lastOk = data.lastRuns.find((r) => r.status === "ok");
  const lastRun = data.lastRuns[0];

  const kpis = [
    {
      label: "Pipeline value",
      value: fmtUsd(pipelineValue),
      sub: `${pipelineCount} open deal${pipelineCount === 1 ? "" : "s"}`,
      href: "/pipeline",
      tone: "text-ink",
    },
    {
      label: "Call queue",
      value: String(data.queue.length),
      sub: `${followUps} follow-up${followUps === 1 ? "" : "s"} due · ${seqDue} sequence step${seqDue === 1 ? "" : "s"}`,
      href: "/prospect",
      tone: data.queue.length > 0 ? "text-acc" : "text-ink",
    },
    {
      label: "Sell-side signals",
      value: String(quiet + slowing),
      sub: `${quiet} gone quiet · ${slowing} slowing · ${data.signals.length} watched`,
      href: "/signals",
      tone: quiet > 0 ? "text-bad" : slowing > 0 ? "text-warn" : "text-ink",
    },
    {
      label: "Buy-side clients",
      value: String(data.activeClients),
      sub: "active want-lists matching live",
      href: "/clients",
      tone: "text-ink",
    },
    {
      label: "Calls this week",
      value: String(data.calls.callsWeek),
      sub: `${data.calls.callsToday} today`,
      href: "/prospect",
      tone: "text-ink",
    },
    {
      label: "Fleet radar",
      value: data.fleet.aircraft.toLocaleString(),
      sub: `${data.fleet.flights.toLocaleString()} flights recorded`,
      href: "/intel",
      tone: "text-ink",
    },
    {
      label: "Registry",
      value: data.regs.toLocaleString(),
      sub: `FAA · +${data.world.toLocaleString()} worldwide`,
      href: "/registry",
      tone: "text-ink",
    },
    {
      label: "Last sync",
      value: lastRun
        ? lastRun.status === "ok"
          ? lastRun.startedAt.toISOString().slice(5, 16).replace("T", " ")
          : lastRun.status.toUpperCase()
        : "never",
      sub: lastOk?.note?.slice(0, 60) ?? "no successful runs yet",
      href: "/intel",
      tone: lastRun?.status === "ok" || !lastRun ? "text-ink" : "text-warn",
    },
  ];

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <span className="text-xs text-dim font-mono">
          {data.org.name} · live data · nothing cached
        </span>
      </div>

      {/* KPI grid */}
      <div data-tour="kpis" className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {kpis.map((c) => (
          <Link
            key={c.label}
            href={c.href}
            className="rounded-lg border border-line bg-panel p-5 hover:border-acc/40 transition-colors"
          >
            <div className="text-[11px] uppercase tracking-wider text-mut mb-2">
              {c.label}
            </div>
            <div className={`text-2xl font-mono ${c.tone}`}>{c.value}</div>
            <div className="text-xs text-dim mt-1">{c.sub}</div>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Deals by stage */}
        <div data-tour="stages" className="rounded-lg border border-line bg-panel">
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
            <span className="text-[11px] uppercase tracking-wider text-mut">
              Pipeline by stage
            </span>
            <Link href="/pipeline" className="text-xs text-acc hover:text-acc2">
              open board →
            </Link>
          </div>
          {pipelineCount === 0 ? (
            <div className="px-4 py-6 text-sm text-dim">
              No deals yet — promote a contact from Prospecting or Contacts.
            </div>
          ) : (
            <div className="px-4 py-4 space-y-2.5">
              {STAGE_ORDER.map((stage) => {
                const d = data.deals.find((x) => x.stage === stage);
                const n = d?.n ?? 0;
                const pct = pipelineCount > 0 ? (n / pipelineCount) * 100 : 0;
                return (
                  <div key={stage} className="flex items-center gap-3 text-sm">
                    <span className="w-20 text-mut text-xs">{STAGE_LABEL[stage]}</span>
                    <div className="h-2 flex-1 rounded bg-panel2 overflow-hidden">
                      <div
                        className="h-full rounded bg-acc/60"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-24 text-right font-mono text-xs text-mut">
                      {n} · {fmtUsd(Number(d?.value ?? 0))}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Next actions — top of the call queue */}
        <div data-tour="next-actions" className="rounded-lg border border-line bg-panel">
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
            <span className="text-[11px] uppercase tracking-wider text-mut">
              Next actions
            </span>
            <Link href="/prospect" className="text-xs text-acc hover:text-acc2">
              full queue →
            </Link>
          </div>
          {data.queue.length === 0 ? (
            <div className="px-4 py-6 text-sm text-dim">
              Queue is clear. Watch aircraft, add contacts, or enroll someone in
              a sequence to fill it.
            </div>
          ) : (
            <ul className="divide-y divide-line/50">
              {data.queue.slice(0, 6).map((q, i) => (
                <li key={q.contactId ?? `n-${q.nNumber}-${i}`} className="px-4 py-2.5 text-sm">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-[10px] text-dim">{i + 1}</span>
                    <span className="text-ink">{q.name}</span>
                    <span className="ml-auto shrink-0 font-mono text-[10px] text-mut">
                      {q.priority}
                    </span>
                  </div>
                  <div className="mt-0.5 pl-5 text-xs text-dim truncate">{q.reason}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Sync health */}
      <div data-tour="feed" className="mt-6 rounded-lg border border-line bg-panel">
        <div className="border-b border-line px-4 py-3 text-[11px] uppercase tracking-wider text-mut">
          Data feed health — last 5 runs
        </div>
        {data.lastRuns.length === 0 ? (
          <div className="px-4 py-5 text-sm text-dim">No ingestion runs yet.</div>
        ) : (
          <table className="w-full text-xs font-mono">
            <tbody>
              {data.lastRuns.map((r) => (
                <tr key={r.id} className="border-b border-line/40 last:border-0">
                  <td className="px-4 py-2 text-mut">
                    {r.startedAt.toISOString().slice(0, 16).replace("T", " ")}
                  </td>
                  <td className="px-4 py-2 text-ink">{r.source}</td>
                  <td
                    className={`px-4 py-2 ${
                      r.status === "ok"
                        ? "text-good"
                        : r.status === "failed"
                          ? "text-bad"
                          : "text-warn"
                    }`}
                  >
                    {r.status.toUpperCase()}
                  </td>
                  <td className="px-4 py-2 text-dim">
                    {r.rowCount != null ? `${r.rowCount.toLocaleString()} rows` : "—"}
                  </td>
                  <td className="px-4 py-2 text-dim truncate max-w-80">{r.note ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
