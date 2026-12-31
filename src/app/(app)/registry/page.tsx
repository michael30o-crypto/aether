import Link from "next/link";
import { and, asc, eq, getTableColumns, ilike, or, sql, type SQL } from "drizzle-orm";
import { ArrowRight, Plane, Search } from "lucide-react";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { dataMode } from "@/lib/data-mode";
import { containsText as contains, identifyModel, makeFilter, modelFilter } from "@/lib/aircraft-models";
import { domesticFields, internationalFields } from "@/lib/clients";
import { countryFilter, coverageGroups, internationalRecords, registrationFilter, registryCoverage, transferLabel, worldKey } from "@/lib/international";
import { ActionForm } from "@/components/Feedback";
import PageHeader from "@/components/PageHeader";
import { CountryField, RegisterCredits, RegisterSource } from "@/components/RegistryCoverage";
import { addToContacts, addToWatch, addWorldToWatch } from "./actions";
import Filters from "./Filters";

export const dynamic = "force-dynamic";
export const metadata = { title: "Aircraft registry" };

const fields = [
  ["name", "Owner or operator", "Registered name"],
  ["make", "Make", "Gulfstream"],
  ["model", "Model", "G550"],
  ["state", "US state", "FL"],
  ["country", "Country or region", ""],
] as const;
const pageSize = 25;

export default async function Registry({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireSession();
  const mode = dataMode();
  const params = await searchParams;
  const read = (name: string) => {
    const value = params[name];
    return typeof value === "string" ? value.trim().slice(0, 100) : "";
  };
  const q = read("q");
  const tail = q.toUpperCase().replace(/^N(?=\d)/, "");
  const name = read("name");
  const make = read("make");
  const model = read("model");
  const state = read("state").toUpperCase();
  const country = read("country");
  const count = fields.filter(([key]) => read(key)).length;
  const page = /^\d{1,6}$/.test(read("page")) ? Math.max(1, Number(read("page"))) : 1;
  const buildUrl = (next: number) => {
    const query = new URLSearchParams({ page: String(next) });
    for (const key of ["q", ...fields.map(f => f[0])]) if (read(key)) query.set(key, read(key));
    return `/registry?${query}`;
  };
  const reg = schema.faaRegistrations;
  const ref = schema.faaAircraftRef;
  const world = schema.worldAircraft;
  const us: (SQL | undefined)[] = [
    q ? or(eq(reg.nNumber, tail), ilike(reg.serialNumber, contains(q)),
      ilike(reg.registrantName, contains(q)), makeFilter(domesticFields, q), modelFilter(domesticFields, q)) : undefined,
    name ? ilike(reg.registrantName, contains(name)) : undefined,
    state ? eq(reg.state, state) : undefined,
    make ? makeFilter(domesticFields, make) : undefined,
    model ? modelFilter(domesticFields, model) : undefined,
  ];
  const outside = [
    internationalRecords(),
    q ? or(registrationFilter(q), ilike(world.serialNumber, contains(q)), ilike(world.operator, contains(q)), ilike(world.owner, contains(q)),
      makeFilter(internationalFields, q), modelFilter(internationalFields, q), eq(world.icao24, q.toLowerCase())) : undefined,
    name ? or(ilike(world.owner, contains(name)), ilike(world.operator, contains(name))) : undefined,
    make ? makeFilter(internationalFields, make) : undefined,
    model ? or(modelFilter(internationalFields, model), ilike(world.typecode, contains(model))) : undefined,
    country ? countryFilter(country, true) : undefined,
  ];
  const [rows, others, { runs, registers }] = await Promise.all([
    country ? [] : db.select({
      tail: reg.nNumber, serial: reg.serialNumber, year: reg.yearMfr, owner: reg.registrantName,
      city: reg.city, state: reg.state, lastAction: reg.lastActionDate, code: reg.modeSCodeHex,
      make: ref.make, model: ref.model,
    }).from(reg).leftJoin(ref, eq(reg.mfrMdlCode, ref.code)).where(and(...us))
      .orderBy(...(q ? [sql`case when ${reg.nNumber} = ${tail} then 0 else 1 end`] : []), asc(reg.nNumber))
      .limit(pageSize + 1).offset((page - 1) * pageSize),
    state || !(q || count) ? [] : db.select({ ...getTableColumns(world), total: sql<number>`(count(*) over())::int` })
      .from(world).where(and(...outside))
      .orderBy(worldKey).limit(pageSize + 1).offset((page - 1) * pageSize),
    registryCoverage(),
  ]);
  const snapshot = runs.find((r) => r.source === "faa-registry");
  const more = rows.length > pageSize || others.length > pageSize;
  return (
    <div>
      <PageHeader title="Aircraft registry" description={mode === "sample" ? "Explore fictional aircraft by registration, serial, owner or model."
        : mode === "opensky" ? "Search national registers and licensed OpenSky metadata." : "Search by registration, serial or model. US registrants are searchable where published."}
        actions={mode === "registry" ? <Link className="secondary-button" href="/clients">Buyer matching <ArrowRight /></Link>
          : <Link className="secondary-button" href="/prospect?tab=intel">Market scan <ArrowRight /></Link>} />
      {snapshot && <p className="hint mb-3">FAA · {snapshot.rows?.toLocaleString("en-US")} US records · Snapshot {(snapshot.published ?? snapshot.at)?.toISOString().slice(0, 10)} · Not a list of aircraft for sale.</p>}
      <RegisterCredits registers={registers} expanded={read("show") === "sources"} />
      <form method="get" className="finder surface">
        <input aria-label="Aircraft search" name="q" type="search" maxLength={100} defaultValue={q}
          placeholder="Registration, serial, owner or model" />
        <Filters count={count}>
          {fields.map(([key, label, placeholder]) => key === "country"
            ? <CountryField key={key} name={key} value={country} registers={registers} />
            : <label key={key}>{label}
            <input name={key} placeholder={placeholder} defaultValue={read(key)} maxLength={key === "state" ? 2 : 100} />
          </label>)}
          <p className="hint full">Use a state for US results or a country or region for international results, not both.</p>
          <button className="primary-button">Apply filters</button>
        </Filters>
        <button className="primary-button"><Search />Search</button>
      </form>
      <div className="toolbar">
        {q || count ? (
          <>
            <Link className="text-link" href="/registry">Clear search</Link>
            {fields.map(([key, title]) => read(key) && <span className="badge" key={key}>{title}: {read(key)}</span>)}
          </>
        ) : <>
          <span className="hint">Quick searches</span>
          <Link className="control" href="/registry?make=GULFSTREAM">Gulfstream</Link>
          <Link className="control" href="/registry?make=BOMBARDIER&state=FL">Bombardier · Florida</Link>
          <Link className="control" href="/registry?make=DASSAULT">Dassault</Link>
          {coverageGroups(registers).map((g) => (
            <Link key={g.value} className="control" href={`/registry?country=${encodeURIComponent(g.value)}`} prefetch={false}>{g.label}</Link>
          ))}
        </>}
      </div>
      {!rows.length && !others.length && (
        <div className="empty surface"><Plane />
          <h2>{state && country ? "Choose a state or a country" : q || count ? "No matching aircraft" : "Registry not imported yet"}</h2>
          <p>{q || count ? "Remove a filter or try the registered manufacturer name." : "A workspace operator needs to import aircraft records. You can still add contacts and deals."}</p>
          <Link className="secondary-button" href={q || count ? "/registry" : "/contacts"}>{q || count ? "Reset search" : "Open contacts"}</Link>
        </div>
      )}
      {!!rows.length && <section className="surface data-scroll">
        <div className="panel-heading"><h2>US registry</h2><span className="hint">{mode === "sample" ? "Sample" : "FAA"} · Page {page}</span></div>
        <table className="records" aria-label="US registry">
          <thead><tr>{["Tail", "Aircraft", "Serial", "Year", "Registered owner", "Location", "Last action", "Actions"].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.slice(0, pageSize).map(row => {
            const type = identifyModel(row.make, row.model, row.serial);
            return (
            <tr key={row.tail}>
              <td><Link href={`/registry/N${row.tail}`} prefetch={false} className="text-link">N{row.tail}</Link></td>
              <td data-label="Aircraft">{[row.make, type.name].filter(Boolean).join(" ") || "—"}
                {type.serialRule && <small className="block text-warn">By serial · Verify variant</small>}
              </td>
              <td data-label="Serial">{row.serial || "—"}</td>
              <td data-label="Year">{row.year ?? "—"}</td>
              <td data-label="Owner">{row.owner ?? "—"}</td>
              <td data-label="Location">{[row.city, row.state].filter(Boolean).join(", ") || "—"}</td>
              <td data-label="Last action">{row.lastAction?.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3") ?? "—"}</td>
              <td><div className="actions">
                {row.owner && <ActionForm action={addToContacts}><input type="hidden" name="nNumber" value={row.tail} /><button className="secondary-button">Add owner</button></ActionForm>}
                {row.code && <ActionForm action={addToWatch}><input type="hidden" name="nNumber" value={row.tail} /><button className="secondary-button">Watch</button></ActionForm>}
              </div></td>
            </tr>
          )})}</tbody>
        </table>
      </section>}
      {!!others.length && <section className="surface data-scroll mt-4">
        <div className="panel-heading"><h2>International registrations</h2><span className="hint">{others[0].total.toLocaleString("en-US")} found · Page {page}</span></div>
        <table className="records" aria-label="Worldwide registry">
          <thead><tr>{["Tail", "Aircraft", "Serial", "Registry", "Built", "Actions"].map(h => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{others.slice(0, pageSize).map(row => {
            const type = identifyModel(row.manufacturer, row.model || row.typecode, row.serialNumber);
            return (
            <tr key={row.id}>
              <td>{row.registration ?? row.icao24}</td>
              <td data-label="Aircraft"><div>{[row.manufacturer, type.name].filter(Boolean).join(" ") || "—"}
                {type.serialRule && <small className="block text-warn">By serial · Verify variant</small>}
                <small className="block text-mut">{[row.model, row.typecode, row.maxPassengers && `${row.maxPassengers} pax`].filter(Boolean).join(" · ")}</small>
                {(row.operator || row.owner) && <small className="block text-mut">{[row.operator, row.owner].filter(Boolean).join(" · ")}</small>}
                {row.saleCents && <small className="block text-warn">{transferLabel(row)} · Not an ask</small>}
              </div></td>
              <td data-label="Serial">{row.serialNumber ?? "—"}</td>
              <td data-label="Country"><div>{row.country ?? "Not recorded"}
                <small className="block text-mut"><RegisterSource source={row.source} registers={registers} /></small>
              </div></td>
              <td data-label="Built">{row.built?.slice(0,4) ?? "—"}</td>
              <td><ActionForm action={addWorldToWatch}>
                <input type="hidden" name="aircraftKey" value={row.icao24 ?? row.registration ?? ""} /><button className="secondary-button">Watch</button>
              </ActionForm></td>
            </tr>
          )})}</tbody>
        </table>
      </section>}
      {(page > 1 || more) && <nav className="actions mt-4" aria-label="Registry pages">
        {page > 1 && <Link href={buildUrl(page - 1)} className="secondary-button">Previous</Link>}
        <span className="hint">Page {page} · up to {pageSize} per registry</span>
        {more && <Link href={buildUrl(page + 1)} prefetch={false} className="secondary-button">Next <ArrowRight /></Link>}
      </nav>}
    </div>
  );
}
