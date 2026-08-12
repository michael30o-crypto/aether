import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { matchesForClient, type ClientMatch } from "@/lib/clients";
import { addToContacts, addToWatch } from "../registry/actions";
import { addClient, deleteClient, toggleClientStatus } from "./actions";

export const dynamic = "force-dynamic";

function fmtBudget(n: number | null) {
  if (!n) return "—";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${n}`;
}

function quietChip(m: ClientMatch) {
  if (m.daysQuiet === null)
    return <span className="text-[10px] text-dim font-mono">NO DATA</span>;
  if (m.daysQuiet > 45)
    return (
      <span className="rounded bg-bad/10 px-1.5 py-0.5 text-[10px] font-mono text-bad">
        QUIET {m.daysQuiet}d
      </span>
    );
  if (m.daysQuiet > 21)
    return (
      <span className="rounded bg-warn/10 px-1.5 py-0.5 text-[10px] font-mono text-warn">
        SLOWING {m.daysQuiet}d
      </span>
    );
  return (
    <span className="rounded bg-good/10 px-1.5 py-0.5 text-[10px] font-mono text-good">
      ACTIVE {m.daysQuiet}d ago
    </span>
  );
}

export default async function Clients() {
  const [org] = await db.select().from(schema.organizations).limit(1);
  const clientRows = org
    ? await db
        .select()
        .from(schema.clients)
        .where(eq(schema.clients.organizationId, org.id))
        .orderBy(schema.clients.createdAt)
    : [];

  const withMatches = await Promise.all(
    clientRows.map(async (c) => ({
      client: c,
      matches: c.status === "active" ? await matchesForClient(c) : [],
    })),
  );

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Clients</h1>
        <span className="text-xs text-dim font-mono">
          buy-side mandates · matched live against registry + flight signals
        </span>
      </div>

      {/* Add-client form */}
      <form
        action={addClient}
        className="mb-8 rounded-lg border border-line bg-panel p-4 grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <input
          name="name"
          required
          placeholder="Client name *"
          className="rounded border border-line bg-panel2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
        />
        <input
          name="company"
          placeholder="Company"
          className="rounded border border-line bg-panel2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
        />
        <input
          name="wantMake"
          placeholder="Wants make (e.g. GULFSTREAM)"
          className="rounded border border-line bg-panel2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
        />
        <input
          name="wantModel"
          placeholder="Wants model (e.g. G550)"
          className="rounded border border-line bg-panel2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
        />
        <input
          name="budgetUsd"
          placeholder="Budget (e.g. 18000000)"
          inputMode="numeric"
          className="rounded border border-line bg-panel2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
        />
        <input
          name="statePref"
          placeholder="State pref (e.g. FL)"
          maxLength={2}
          className="rounded border border-line bg-panel2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
        />
        <input
          name="notes"
          placeholder="Notes"
          className="rounded border border-line bg-panel2 px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
        />
        <button
          type="submit"
          className="rounded border border-acc/40 bg-acc/10 px-4 py-2 text-sm text-acc2 hover:bg-acc/20 transition-colors"
        >
          + Add client
        </button>
        <p className="col-span-2 lg:col-span-4 text-[11px] text-dim -mt-1">
          Make or model is required — that&apos;s what the matcher hunts with.
        </p>
      </form>

      {withMatches.length === 0 && (
        <div className="rounded-lg border border-line bg-panel px-6 py-10 text-center text-sm text-mut">
          No clients yet. Add a buyer above — ALTIMETER immediately scans the
          registry and flight signals for aircraft they&apos;d want.
        </div>
      )}

      <div className="space-y-6">
        {withMatches.map(({ client: c, matches }) => (
          <div key={c.id} className="rounded-lg border border-line bg-panel">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
              <span className="font-semibold">{c.name}</span>
              {c.company && <span className="text-sm text-mut">{c.company}</span>}
              <span className="font-mono text-xs text-acc">
                wants {[c.wantMake, c.wantModel].filter(Boolean).join(" ")}
                {c.statePref ? ` · ${c.statePref}` : ""}
              </span>
              <span className="font-mono text-xs text-dim">
                budget {fmtBudget(c.budgetUsd)}
              </span>
              {c.status === "paused" && (
                <span className="rounded bg-warn/10 px-1.5 py-0.5 text-[10px] font-mono text-warn">
                  PAUSED
                </span>
              )}
              <div className="ml-auto flex gap-1.5">
                <form action={toggleClientStatus}>
                  <input type="hidden" name="id" value={c.id} />
                  <button
                    type="submit"
                    className="rounded border border-line px-2.5 py-1 text-xs text-mut hover:bg-panel2 transition-colors"
                  >
                    {c.status === "active" ? "Pause" : "Resume"}
                  </button>
                </form>
                <form action={deleteClient}>
                  <input type="hidden" name="id" value={c.id} />
                  <button
                    type="submit"
                    className="rounded border border-bad/30 px-2.5 py-1 text-xs text-bad hover:bg-bad/10 transition-colors"
                  >
                    Remove
                  </button>
                </form>
              </div>
            </div>
            {c.notes && (
              <div className="border-b border-line px-4 py-2 text-xs text-mut">{c.notes}</div>
            )}

            {c.status === "paused" ? (
              <div className="px-4 py-4 text-sm text-dim">
                Matching paused for this client.
              </div>
            ) : matches.length === 0 ? (
              <div className="px-4 py-4 text-sm text-dim">
                No registry matches for this want-list. Check spelling — the FAA
                registry uses uppercase manufacturer names (GULFSTREAM, BOMBARDIER).
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                    {["Tail", "Aircraft", "Year", "Owner", "State", "Signal", ""].map((h) => (
                      <th key={h} className="px-4 py-2 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matches.map((m) => (
                    <tr key={m.nNumber} className="border-b border-line/50 hover:bg-panel2">
                      <td className="px-4 py-2 font-mono">
                        <a href={`/registry/N${m.nNumber}`} className="text-acc hover:text-acc2">
                          N{m.nNumber}
                        </a>
                      </td>
                      <td className="px-4 py-2">
                        {[m.make, m.model].filter(Boolean).join(" ") || "—"}
                      </td>
                      <td className="px-4 py-2 text-mut">{m.yearMfr ?? "—"}</td>
                      <td className="px-4 py-2">{m.registrantName ?? "—"}</td>
                      <td className="px-4 py-2 text-mut">{m.regState ?? "—"}</td>
                      <td className="px-4 py-2">{quietChip(m)}</td>
                      <td className="px-4 py-2">
                        <div className="flex gap-1.5">
                          <form action={addToContacts}>
                            <input type="hidden" name="nNumber" value={m.nNumber} />
                            <button
                              type="submit"
                              className="rounded border border-good/40 px-2.5 py-1 text-xs text-good hover:bg-good/10 transition-colors"
                            >
                              + Contact
                            </button>
                          </form>
                          <form action={addToWatch}>
                            <input type="hidden" name="nNumber" value={m.nNumber} />
                            <button
                              type="submit"
                              className="rounded border border-acc/40 px-2.5 py-1 text-xs text-acc2 hover:bg-acc/10 transition-colors"
                            >
                              ◉ Watch
                            </button>
                          </form>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {matches.length === 25 && (
              <div className="px-4 py-2 text-xs text-dim border-t border-line">
                Top 25 shown, quietest first — tighten make/model/state to narrow.
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
