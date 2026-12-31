import Link from "next/link";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import {
  ArrowRight, ArrowUpRight, CalendarClock, ChevronRight, FileText, Handshake, Layers,
  ListChecks, Phone, Plane, Radio, Search,
} from "lucide-react";
import AircraftBanner from "@/components/AircraftBanner";
import { db, schema } from "@/db";
import { askLabel, mandateLabel, matchKey, priorityMatch } from "@/lib/clients";
import { estimateBasis } from "@/lib/valuation";
import { computeSignals, type AircraftSignal } from "@/lib/flight-sync";
import { usd } from "@/lib/money";
import { dataMode, observationSource } from "@/lib/data-mode";
import { coverageGroups, registryCoverage } from "@/lib/international";
import { registries } from "@/lib/registries";
import { buildDailyBrief } from "@/lib/prospecting";
import { requireSession } from "@/lib/session";
import { describeSignal, observationDate, tailLabel } from "@/lib/signals";
import { STAGES, stageLabels } from "./pipeline/stages";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

async function Activity({ orgId, signals }: { orgId: string; signals: AircraftSignal[] }) {
  const latest = Math.max(0, ...signals.map(s => s.lastSeen?.getTime() ?? 0));
  if (!latest) return (
    <div className="empty">
      <Radio /><h3>{signals.length ? "No observations yet" : "Start a watchlist"}</h3>
      <p>{signals.length ? "Check your data feed in the daily brief." : "Watch an aircraft to see when its transponder was last observed."}</p>
      <Link className="secondary-button" href={signals.length ? "/prospect?tab=signals" : "/registry"}>
        {signals.length ? "Check coverage" : "Search aircraft"}
      </Link>
    </div>
  );
  const start = new Date(latest);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - 13);
  const fa = schema.flightActivity;
  const w = schema.aircraftWatch;
  const day = sql<string>`to_char(${fa.lastSeen}, 'YYYY-MM-DD')`;
  const rows = await db.select({ day, count: sql<number>`count(*)::int` })
    .from(fa).innerJoin(w, eq(w.icao24, fa.icao24))
    .where(and(eq(w.organizationId, orgId), gte(fa.lastSeen, start)))
    .groupBy(day);
  const days = Array.from({ length: 14 }, (_, index) => {
    const date = new Date(start.getTime() + index * 86_400_000).toISOString().slice(0, 10);
    return { date, count: rows.find(r => r.day === date)?.count ?? 0 };
  });
  const max = Math.max(1, ...days.map(d => d.count));
  const total = days.reduce((sum, d) => sum + d.count, 0);
  return (
    <div className="activity">
      <div className="between">
        <span><strong>{total}</strong> observed sessions</span>
        <span className="hint">14 days to {days[13].date}</span>
      </div>
      <div className="bar-plot" role="img" aria-label={days.map(d => `${d.date}: ${d.count}`).join(", ")}>
        {days.map(d => (
          <div key={d.date} title={`${d.date} · ${d.count} sessions`}>
            <i style={{ height: `${100 * d.count / max}%` }} />
            <span>{d.date.slice(-2)}</span>
          </div>
        ))}
      </div>
      <p className="hint">Watchlist · {observationSource()} · Observations are not flight hours.</p>
    </div>
  );
}

export default async function Dashboard() {
  const { org } = await requireSession();
  const watch = computeSignals(org.id);
  const d = schema.deals;
  const c = schema.clients;
  const ingest = schema.ingestRuns;
  const registryOnly = dataMode() === "registry";
  const [stages, { queue }, signals, buyers, latestRuns, [lastSuccess], { runs: coverage, registers }] = await Promise.all([
    db.select({
      stage: d.stage, count: sql<number>`count(*)::int`,
      priced: sql<number>`count(${d.valueUsd})::int`, total: sql<number>`coalesce(sum(${d.valueUsd}), 0)::float8`,
    }).from(d).where(eq(d.organizationId, org.id)).groupBy(d.stage),
    buildDailyBrief(org.id, watch),
    watch,
    db.select().from(c).where(and(eq(c.organizationId, org.id), eq(c.status, "active"))).orderBy(desc(c.createdAt)),
    db.select({ source: ingest.source, started: ingest.startedAt, status: ingest.status, rows: ingest.rowCount })
      .from(ingest).orderBy(desc(ingest.startedAt)).limit(5),
    db.select({ at: ingest.finishedAt }).from(ingest)
      .where(and(eq(ingest.source, "flight-sync"), eq(ingest.status, "ok")))
      .orderBy(desc(ingest.finishedAt)).limit(1),
    registryOnly ? registryCoverage() : { runs: [], registers: [] },
  ]);
  const priority = await priorityMatch(org.id, buyers, signals.filter(s => s.usRegistration).map(s => s.nNumber),
    signals.filter(s => !s.usRegistration).map(s => s.icao24 ?? s.nNumber));
  const registry = coverage.find(r => r.source === "faa-registry");
  const pipeline = stages.reduce((sum, item) => sum + item.total, 0);
  const deals = stages.reduce((sum, item) => sum + item.count, 0);
  const priced = stages.reduce((sum, item) => sum + item.priced, 0);
  const due = queue.filter(q => q.priority === "FOLLOW-UP").length;
  const today = new Date();
  const fresh = lastSuccess?.at && today.getTime() - lastSuccess.at.getTime() < 86_400_000;
  const inventory = signals.toSorted((a, b) => (b.lastSeen?.getTime() ?? 0) - (a.lastSeen?.getTime() ?? 0));
  const metrics = [
    { label: "Active deals", value: deals, href: "/pipeline", icon: Handshake },
    { label: "Pipeline", value: priced ? usd(pipeline) : "—", href: "#pipeline", icon: Layers },
    { label: "Mandates", value: buyers.length, href: "/clients", icon: FileText },
    { label: "Follow-ups due", value: due, href: "/prospect", icon: CalendarClock },
  ];
  return (
    <div className="dashboard">
      <header className="desk-heading">
        <div><h1>Dashboard</h1><span>{today.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })}</span></div>
        <Link href="/prospect" className="text-link">Daily brief <ArrowRight /></Link>
      </header>
      <AircraftBanner runway={!priority}>
        {priority ? (
          <>
            <p className="eyebrow">Priority match · {priority.aircraft.listingUpdatedAt ? "Active listing" : priority.aircraft.seller?.response === "open" ? "Owner call" : "Watchlist"}</p>
            <h2>{tailLabel(priority.aircraft)}</h2>
            <p className="model">{[priority.aircraft.yearMfr, priority.aircraft.make, priority.aircraft.model].filter(Boolean).join(" ")}</p>
            {!priority.aircraft.usRegistration && <p>
              {[priority.aircraft.country, priority.aircraft.source, registers.find((r) => r.source === priority.aircraft.source)?.date].filter(Boolean).join(" · ")}
            </p>}
            <p>{priority.buyer.company ?? priority.buyer.name}
              {priority.buyer.budgetUsd != null && <> · {usd(priority.buyer.budgetUsd)} budget</>}
            </p>
            <p className="price-line">{priority.aircraft.askingUsd != null
              ? `${usd(priority.aircraft.askingUsd, true)} · ${askLabel(priority.aircraft.askConfirmedAt)}`
              : priority.aircraft.estimatedValue == null ? "Price unknown"
              : `${usd(priority.aircraft.estimatedValue)} · ${estimateBasis(priority.aircraft.compCount)}`}
              {priority.aircraft.askingUsd != null && priority.buyer.budgetUsd != null &&
                (priority.buyer.budgetUsd === priority.aircraft.askingUsd ? " · At budget"
                  : ` · ${usd(priority.buyer.budgetUsd - priority.aircraft.askingUsd)} below budget`)}
            </p>
            <p className="match-note">{priority.aircraft.serialRule?.reason ?? (priority.aircraft.seller?.response === "open"
              ? `Open to a sale · Owner call ${priority.aircraft.seller.at.toISOString().slice(0, 10)}`
              : priority.aircraft.listingUpdatedAt
                ? `Updated ${priority.aircraft.listingUpdatedAt.toISOString().slice(0, 10)} · Confirm terms with the seller.`
                : "No active listing. Confirm availability with the owner.")}</p>
            <Link className="primary-button" href={`/clients?buyer=${priority.buyer.id}&tail=${matchKey(priority.aircraft)}#mandate`}>
              Review match <ArrowUpRight />
            </Link>
          </>
        ) : (
          <>
            <p className="eyebrow">{buyers.length ? "Latest buyer mandate" : "Buyer mandates"}</p>
            <h2>{buyers.length ? buyers[0].company ?? buyers[0].name : "What’s your buyer looking for?"}</h2>
            <p>{buyers.length
              ? `${mandateLabel(buyers[0])} · No priority match in your listings or watchlist. Review registry candidates.`
              : "Start with the route, passenger count or a specific model. Add a budget to narrow the search."}</p>
            <Link className="primary-button" href={buyers.length ? `/clients?buyer=${buyers[0].id}#matches` : "/clients?new=1"}>
              {buyers.length ? "Review registry matches" : "Add a mandate"} <ArrowRight />
            </Link>
          </>
        )}
      </AircraftBanner>
      <div className="metrics">
        {metrics.map(m => (
          <Link key={m.label} href={m.href}>
            <m.icon aria-hidden="true" /><span>{m.label}<strong>{m.value}</strong></span>
          </Link>
        ))}
      </div>
      <div className="desk-grid">
        <section className="surface queue">
          <div className="panel-heading">
            <h2>Today’s queue <span className="count">{queue.length}</span></h2>
            <Link href="/prospect" className="text-link">View all <ChevronRight /></Link>
          </div>
          {!queue.length ? (
            <div className="empty"><ListChecks /><h3>No calls due</h3>
              <p>Set a follow-up or add a contact to start your queue.</p>
              <Link href="/contacts" className="secondary-button">Open contacts</Link>
            </div>
          ) : (
            <ol className="queue-preview">
              {queue.slice(0, 3).map(item => (
                <li key={item.contactId ?? item.nNumber}>
                  <Link href={`/prospect?task=${item.contactId ?? item.nNumber}#task-${item.contactId ?? item.nNumber}`}>
                    <span className={`badge ${item.priority === "FOLLOW-UP" ? "attention" : ""}`}>{item.label}</span>
                    <span><strong>{item.name}</strong><small>{item.reason}</small></span>
                    {item.seq && item.seq.kind !== "call" ? <FileText /> : item.contactId ? <Phone /> : <Search />}
                  </Link>
                </li>
              ))}
            </ol>
          )}
        </section>
        <section className="surface observations">
          {registryOnly ? <>
            <div className="panel-heading">
              <h2>Registry coverage</h2>
              <Link href="/registry" className="text-link">Search aircraft <ChevronRight /></Link>
            </div>
            <div className="pad">
              <dl className="facts">
                <div><dt>US registrations</dt><dd>{registry?.rows?.toLocaleString("en-US") ?? "Not loaded"}</dd></div>
                {coverageGroups(registers).map((g) => <div key={g.value}>
                  <dt>{g.label}</dt>
                  <dd><Link className="text-link" href={`/registry?country=${encodeURIComponent(g.value)}`} prefetch={false}>
                    <span className="sr-only">Browse {g.value} registrations:</span>{g.count.toLocaleString("en-US")} <ArrowUpRight />
                  </Link></dd>
                </div>)}
                {[["faa-dereg", "Cancellations"], ["ourairports", "Airports"]].map(([source, label]) => <div key={source}><dt>{label}</dt>
                  <dd>{coverage.find(r => r.source === source)?.rows?.toLocaleString("en-US") ?? "Not loaded"}</dd>
                </div>)}
              </dl>
              <p className="note">{registry ? `FAA snapshot · ${(registry.published ?? registry.at)?.toISOString().slice(0, 10)} · Imported ${observationDate(registry.at)}` : "FAA data has not been imported."}</p>
              <p className="hint">Selected registers only. Registration does not establish availability. Flight tracking is off.</p>
              <div className="actions mt-2">
                {!!registers.length && <Link className="text-link" href="/registry?show=sources#registers">Sources and dates <ArrowRight /></Link>}
                {registers.some(r => r.source === registries.br.source) && <Link className="text-link" href="/market?tab=transfers">Brazilian transfers <ArrowRight /></Link>}
              </div>
            </div>
          </> : <>
          <div className="panel-heading">
            <h2>Flight activity</h2>
            <Link href="/prospect?tab=signals" className={`text-link ${fresh ? "" : "text-warn"}`}>
              {dataMode() !== "opensky" ? observationSource() : fresh ? "Coverage" : lastSuccess ? "Data delayed" : "Check feed"} <ChevronRight />
            </Link>
          </div>
          <Activity orgId={org.id} signals={signals} />
          </>}
        </section>
      </div>
      <section className="surface">
        <div className="panel-heading">
          <h2>Watchlist <span className="count">{inventory.length}</span></h2>
          <Link className="text-link" href="/prospect?tab=signals">All signals <ChevronRight /></Link>
        </div>
        {inventory.length ? (
          <ul className="watch-rows">
            {inventory.slice(0, 5).map(row => {
              const signal = describeSignal(row);
              return (
                <li key={row.watchId}>
                  <Link href={row.usRegistration ? `/registry/N${row.nNumber}` : `/prospect?tab=signals#watch-${row.watchId}`}>
                    <span className="tail"><Plane />{tailLabel(row)}</span>
                    <span className="airframe-name">{[row.year, row.label ?? row.model].filter(Boolean).join(" ") || row.icao24}</span>
                    <span className="watch-price">{row.askingUsd != null ? `${usd(row.askingUsd)} ask` : "No ask"}</span>
                    <span className={`badge ${signal.tone}`}>{registryOnly ? "Watching" : signal.label}</span>
                    <time className="hint">{registryOnly ? "" : observationDate(row.lastSeen)}</time><ChevronRight />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <p className="pad hint">Choose <strong>Watch</strong> from an aircraft record. <Link href="/registry">Browse aircraft</Link></p>}
      </section>
      <section className="surface" id="pipeline">
        <div className="panel-heading"><h2>Pipeline by stage</h2><Link className="text-link" href="/pipeline">Board <ChevronRight /></Link></div>
        <div className="stage-strip">{STAGES.map(stage => {
          const group = stages.find(s => s.stage === stage);
          return <Link href={`/pipeline?view=list&stage=${stage}`} key={stage}>
            <span>{stageLabels[stage]} · {group?.count ?? 0}</span>
            <strong>{group?.priced ? usd(group.total) : "—"}</strong>
            <i style={{ width: `${deals ? (group?.count ?? 0) * 100 / deals : 0}%` }} />
          </Link>;
        })}</div>
        <p className="hint pad">Recorded USD values for {priced} of {deals} deals. Not weighted revenue or commission.</p>
      </section>
      <details className="surface feeds" id="feeds">
        <summary>Data feeds <span className="hint">{registryOnly ? "Registry imports" : `Last successful flight sync: ${observationDate(lastSuccess?.at ?? null)}`}</span></summary>
        <div className="pad">
          {latestRuns.length ? latestRuns.map((run, i) => (
            <p key={i} className="between">
              <strong>{run.source}</strong><time>{observationDate(run.started)}</time>
              <span>{run.status === "running" && run.source === "flight-sync" && today.getTime() - run.started.getTime() > 1_800_000 ? "Stale" : run.status}
                {run.rows != null && ` · ${run.rows.toLocaleString()} rows`}</span>
            </p>
          )) : <p>No imports yet.</p>}
          <p>Coverage gaps do not establish seller intent. <Link href="/prospect?tab=signals">Review coverage</Link></p>
        </div>
      </details>
    </div>
  );
}
