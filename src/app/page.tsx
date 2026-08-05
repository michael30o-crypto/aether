import Link from "next/link";
import { desc, sql } from "drizzle-orm";
import { db, schema } from "@/db";

export const dynamic = "force-dynamic";

async function getStats() {
  try {
    const [regs] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.faaRegistrations);
    const [models] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.faaAircraftRef);
    const [contacts] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.contacts);
    const [lastRun] = await db
      .select()
      .from(schema.ingestRuns)
      .orderBy(desc(schema.ingestRuns.startedAt))
      .limit(1);
    const [org] = await db.select().from(schema.organizations).limit(1);
    return { regs: regs.n, models: models.n, contacts: contacts.n, lastRun, org };
  } catch {
    return null;
  }
}

export default async function Dashboard() {
  const stats = await getStats();

  if (!stats) {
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

  const cards = [
    { label: "Registrations on file", value: stats.regs.toLocaleString(), sub: "FAA civil registry" },
    { label: "Aircraft models", value: stats.models.toLocaleString(), sub: "reference data" },
    { label: "Verified contacts", value: stats.contacts.toLocaleString(), sub: "with provenance" },
    {
      label: "Last registry sync",
      value: stats.lastRun
        ? stats.lastRun.status === "ok"
          ? stats.lastRun.startedAt.toISOString().slice(0, 10)
          : stats.lastRun.status
        : "never",
      sub: stats.lastRun?.note ?? "run npm run ingest:faa",
    },
  ];

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <span className="text-xs text-dim font-mono">
          {stats.org?.name ?? "no organization"} · live data
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {cards.map((c) => (
          <div key={c.label} className="rounded-lg border border-line bg-panel p-5">
            <div className="text-[11px] uppercase tracking-wider text-mut mb-2">
              {c.label}
            </div>
            <div className="text-2xl font-mono text-ink">{c.value}</div>
            <div className="text-xs text-dim mt-1">{c.sub}</div>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-line bg-panel p-6 max-w-2xl">
        <div className="text-[11px] uppercase tracking-wider text-acc mb-3 font-mono">
          Module 01 — Verified ownership
        </div>
        <p className="text-sm text-mut leading-relaxed mb-4">
          Every contact in ALTIMETER traces back to a source. The FAA Civil
          Aircraft Registry is loaded locally, refreshed on demand, and every
          owner record carries its registration, serial number, and last
          action date. No guessed emails, no stale lists.
        </p>
        <Link
          href="/registry"
          className="inline-block rounded border border-acc/40 bg-acc/10 px-4 py-2 text-sm text-acc2 hover:bg-acc/20 transition-colors"
        >
          Search the registry →
        </Link>
      </div>
    </div>
  );
}
