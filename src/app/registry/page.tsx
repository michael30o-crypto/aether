import { and, eq, ilike, ne, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { addToContacts, addToWatch, addWorldToWatch } from "./actions";

export const dynamic = "force-dynamic";

const REGISTRANT_TYPE: Record<string, string> = {
  "1": "Individual",
  "2": "Partnership",
  "3": "Corporation",
  "4": "Co-Owned",
  "5": "Government",
  "7": "LLC",
  "8": "Non-Citizen Corp",
  "9": "Non-Citizen Co-Owned",
};

type Search = {
  name?: string;
  make?: string;
  model?: string;
  state?: string;
  country?: string;
};

async function search(params: Search) {
  const filters: SQL[] = [];
  if (params.name)
    filters.push(ilike(schema.faaRegistrations.registrantName, `%${params.name}%`));
  if (params.state)
    filters.push(eq(schema.faaRegistrations.state, params.state.toUpperCase()));
  if (params.make) filters.push(ilike(schema.faaAircraftRef.make, `%${params.make}%`));
  if (params.model)
    filters.push(ilike(schema.faaAircraftRef.model, `%${params.model}%`));

  return db
    .select({
      nNumber: schema.faaRegistrations.nNumber,
      serialNumber: schema.faaRegistrations.serialNumber,
      yearMfr: schema.faaRegistrations.yearMfr,
      registrantType: schema.faaRegistrations.registrantType,
      registrantName: schema.faaRegistrations.registrantName,
      city: schema.faaRegistrations.city,
      state: schema.faaRegistrations.state,
      lastActionDate: schema.faaRegistrations.lastActionDate,
      modeSCodeHex: schema.faaRegistrations.modeSCodeHex,
      make: schema.faaAircraftRef.make,
      model: schema.faaAircraftRef.model,
    })
    .from(schema.faaRegistrations)
    .innerJoin(
      schema.faaAircraftRef,
      eq(schema.faaRegistrations.mfrMdlCode, schema.faaAircraftRef.code),
    )
    .where(filters.length ? and(...filters) : sql`true`)
    .limit(50);
}

/** Worldwide registry search (OpenSky metadata, non-US — FAA covers the US). */
async function searchWorld(params: Search) {
  const filters: SQL[] = [
    ne(schema.worldAircraft.country, "United States"),
  ];
  if (params.name) {
    const f = or(
      ilike(schema.worldAircraft.owner, `%${params.name}%`),
      ilike(schema.worldAircraft.operator, `%${params.name}%`),
    );
    if (f) filters.push(f);
  }
  if (params.make)
    filters.push(ilike(schema.worldAircraft.manufacturer, `%${params.make}%`));
  if (params.model) {
    const f = or(
      ilike(schema.worldAircraft.model, `%${params.model}%`),
      ilike(schema.worldAircraft.typecode, `%${params.model}%`),
    );
    if (f) filters.push(f);
  }
  if (params.country)
    filters.push(ilike(schema.worldAircraft.country, `%${params.country}%`));

  return db
    .select()
    .from(schema.worldAircraft)
    .where(and(...filters))
    .limit(50);
}

function fmtDate(d: string | null) {
  if (!d || d.length !== 8) return "—";
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
}

export default async function Registry({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  const params = await searchParams;
  const hasQuery = Boolean(
    params.name || params.make || params.model || params.state || params.country,
  );
  // US-state filter is FAA-only; country filter is world-only.
  const rows = hasQuery && !params.country ? await search(params) : [];
  const worldRows =
    hasQuery && !params.state && (params.name || params.make || params.model || params.country)
      ? await searchWorld(params)
      : [];

  return (
    <div>
      <div className="flex items-baseline justify-between mb-6">
        <h1 className="text-xl font-semibold">Registry</h1>
        <span className="text-xs text-dim font-mono">
          FAA registry + worldwide Mode S database · public record
        </span>
      </div>

      <form className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-6" method="GET">
        {(
          [
            ["name", "Owner name", params.name],
            ["make", "Make (e.g. GULFSTREAM)", params.make],
            ["model", "Model (e.g. G550)", params.model],
            ["state", "US state (e.g. FL)", params.state],
            ["country", "Country (e.g. Germany)", params.country],
          ] as const
        ).map(([key, placeholder, value]) => (
          <input
            key={key}
            name={key}
            defaultValue={value ?? ""}
            placeholder={placeholder}
            className="rounded border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-dim focus:border-acc focus:outline-none"
          />
        ))}
        <button
          type="submit"
          className="rounded border border-acc/40 bg-acc/10 px-4 py-2 text-sm text-acc2 hover:bg-acc/20 transition-colors"
        >
          Search
        </button>
      </form>

      {!hasQuery && (
        <div className="text-sm text-mut">
          Try:{" "}
          {[
            ["GULFSTREAM owners", "/registry?make=GULFSTREAM"],
            ["BOMBARDIER in Florida", "/registry?make=BOMBARDIER&state=FL"],
            ["G550 fleet", "/registry?model=G550"],
            ["G650s in the UAE", "/registry?model=G650&country=United Arab Emirates"],
            ["German Gulfstreams", "/registry?make=GULFSTREAM&country=Germany"],
          ].map(([label, href], i) => (
            <span key={href}>
              {i > 0 && " · "}
              <a href={href} className="text-acc hover:text-acc2">
                {label}
              </a>
            </span>
          ))}
        </div>
      )}

      {hasQuery && !params.country && (
        <div className="rounded-lg border border-line bg-panel overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                {["Tail", "Aircraft", "S/N", "Year", "Registered owner", "Location", "Last action", ""].map(
                  (h) => (
                    <th key={h} className="px-4 py-3 font-medium">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-dim">
                    No US matches. The registry uses uppercase manufacturer names.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.nNumber} className="border-b border-line/50 hover:bg-panel2">
                  <td className="px-4 py-2.5 font-mono">
                    <a
                      href={`/registry/N${r.nNumber}`}
                      className="text-acc hover:text-acc2 underline decoration-acc/30 underline-offset-2"
                    >
                      N{r.nNumber}
                    </a>
                  </td>
                  <td className="px-4 py-2.5">
                    {r.make} {r.model}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-mut">{r.serialNumber}</td>
                  <td className="px-4 py-2.5 text-mut">{r.yearMfr ?? "—"}</td>
                  <td className="px-4 py-2.5">
                    {r.registrantName ?? "—"}
                    <span className="ml-2 text-[10px] text-dim">
                      {REGISTRANT_TYPE[r.registrantType ?? ""] ?? ""}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-mut">
                    {[r.city, r.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-dim">
                    {fmtDate(r.lastActionDate)}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex gap-1.5">
                      <form action={addToContacts}>
                        <input type="hidden" name="nNumber" value={r.nNumber} />
                        <button
                          type="submit"
                          className="rounded border border-good/40 px-2.5 py-1 text-xs text-good hover:bg-good/10 transition-colors"
                        >
                          + Contact
                        </button>
                      </form>
                      {r.modeSCodeHex && (
                        <form action={addToWatch}>
                          <input type="hidden" name="nNumber" value={r.nNumber} />
                          <button
                            type="submit"
                            className="rounded border border-acc/40 px-2.5 py-1 text-xs text-acc2 hover:bg-acc/10 transition-colors"
                          >
                            ◉ Watch
                          </button>
                        </form>
                      )}
                    </div>
                  </td>

                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 50 && (
            <div className="px-4 py-2 text-xs text-dim border-t border-line">
              Showing first 50 matches — narrow the search.
            </div>
          )}
        </div>
      )}

      {worldRows.length > 0 && (
        <div className="mt-6">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="text-sm font-semibold text-ink">
              Worldwide registry · non-US
            </h2>
            <span className="text-xs text-dim font-mono">
              OpenSky Mode S metadata · ~520K aircraft · country derived from
              ICAO hex block
            </span>
          </div>
          <div className="rounded-lg border border-line bg-panel overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-[11px] uppercase tracking-wider text-mut">
                  {["Reg", "Aircraft", "Type", "Operator", "Owner", "Country", "Built", ""].map(
                    (h) => (
                      <th key={h} className="px-4 py-3 font-medium">
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {worldRows.map((r) => (
                  <tr key={r.icao24} className="border-b border-line/50 hover:bg-panel2">
                    <td className="px-4 py-2.5 font-mono text-acc2">
                      {r.registration ?? r.icao24}
                    </td>
                    <td className="px-4 py-2.5">
                      {[r.manufacturer, r.model].filter(Boolean).join(" ") || "—"}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-mut">{r.typecode ?? "—"}</td>
                    <td className="px-4 py-2.5 text-mut">{r.operator ?? "—"}</td>
                    <td className="px-4 py-2.5">{r.owner ?? "—"}</td>
                    <td className="px-4 py-2.5 text-mut">{r.country ?? "—"}</td>
                    <td className="px-4 py-2.5 font-mono text-dim">
                      {r.built ? r.built.slice(0, 4) : "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      <form action={addWorldToWatch}>
                        <input type="hidden" name="icao24" value={r.icao24} />
                        <button
                          type="submit"
                          className="rounded border border-acc/40 px-2.5 py-1 text-xs text-acc2 hover:bg-acc/10 transition-colors"
                        >
                          ◉ Watch
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {worldRows.length === 50 && (
              <div className="px-4 py-2 text-xs text-dim border-t border-line">
                Showing first 50 worldwide matches — narrow the search.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
