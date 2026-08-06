import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { createDeal } from "../pipeline/actions";

export const dynamic = "force-dynamic";

export default async function Contacts() {
  const rows = await db
    .select()
    .from(schema.contacts)
    .orderBy(desc(schema.contacts.createdAt))
    .limit(200);

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Contacts</h1>
        <span className="text-xs text-dim font-mono">
          {rows.length} contacts · every record has a source
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-line bg-panel p-8 max-w-lg text-sm text-mut">
          No contacts yet. Search the{" "}
          <a href="/registry" className="text-acc hover:text-acc2">
            registry
          </a>{" "}
          and promote verified owners with “+ Contact”.
        </div>
      ) : (
        <div className="rounded-lg border border-line bg-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Name", "Kind", "Location", "Verification", "Notes", "Added", ""].map((h, i) => (
                  <th key={i} className="px-4 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="border-b border-line/50 hover:bg-panel2">
                  <td className="px-4 py-2.5 text-ink">{c.name}</td>
                  <td className="px-4 py-2.5">
                    <span className="rounded bg-panel2 border border-line px-2 py-0.5 text-xs text-mut">
                      {c.kind}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-mut">
                    {[c.city, c.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    {c.verifiedSource ? (
                      <span className="text-xs text-good font-mono">
                        ✓ {c.verifiedSource}
                        {c.registryNNumber ? (
                          <>
                            {" · "}
                            <a
                              href={`/registry/N${c.registryNNumber}`}
                              className="text-acc hover:text-acc2"
                            >
                              N{c.registryNNumber}
                            </a>
                          </>
                        ) : (
                          ""
                        )}
                      </span>
                    ) : (
                      <span className="text-xs text-dim">unverified</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-mut text-xs max-w-64 truncate">
                    {c.notes ?? "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-dim text-xs">
                    {c.createdAt.toISOString().slice(0, 10)}
                  </td>
                  <td className="px-4 py-2.5">
                    <form action={createDeal}>
                      <input type="hidden" name="contactId" value={c.id} />
                      <button
                        type="submit"
                        className="rounded border border-line bg-panel2 px-2 py-1 text-[11px] text-mut hover:text-ink hover:border-acc/40 transition-colors"
                        title="Open a deal with this contact"
                      >
                        + Deal
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
