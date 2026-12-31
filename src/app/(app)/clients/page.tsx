import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { ArrowUpRight, BookmarkPlus, Plus, UserPlus } from "lucide-react";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { askLabel, mandateLabel, MATCH_PAGE_SIZE, matchKey, matchesForClient, requiredRange } from "@/lib/clients";
import { dataMode } from "@/lib/data-mode";
import { BRAZIL_SOURCE, matchesCountry, registryCoverage, transferLabel, type LoadedRegisters } from "@/lib/international";
import { isInternationalKey } from "@/lib/registries";
import { estimateBasis } from "@/lib/valuation";
import { models } from "@/lib/aircraft-models";
import ModelEvidence from "@/components/ModelEvidence";
import { observationDate } from "@/lib/signals";
import { usd } from "@/lib/money";
import { ActionForm } from "@/components/Feedback";
import PageHeader from "@/components/PageHeader";
import { CountryField, RegisterSource } from "@/components/RegistryCoverage";
import { addToContacts, addToWatch, addWorldToWatch } from "../registry/actions";
import { deleteClient, saveClient, toggleClientStatus } from "./actions";
import CoverageFields from "./CoverageFields";

export const dynamic = "force-dynamic";
export const metadata = { title: "Buyers" };

type PointOfContact = Pick<typeof schema.contacts.$inferSelect, "id" | "name" | "company">;
const priceChoices = { any: "Asks and estimates", listed: "Recorded asks only", confirmed: "Broker-confirmed asks only" } as const;

function MandateForm({ buyer, contacts, registers }: {
  buyer?: typeof schema.clients.$inferSelect; contacts: PointOfContact[]; registers: LoadedRegisters;
}) {
  return (
    <ActionForm action={saveClient} className="editor surface mandate-editor" reset>
      {buyer && <input type="hidden" name="id" value={buyer.id} />}
      <label>Buyer name<input name="name" defaultValue={buyer?.name} required maxLength={200} autoComplete="off" /></label>
      <label>Company<input name="company" defaultValue={buyer?.company ?? ""} maxLength={200} /></label>
      {!!contacts.length && <label>Point of contact
        <select name="contactId" defaultValue={buyer?.contactId ?? ""}>
          <option value="">Not linked</option>
          {contacts.map(c => <option value={c.id} key={c.id}>{c.name}{c.company && ` · ${c.company}`}</option>)}
        </select>
      </label>}
      <label>Make<input name="wantMake" defaultValue={buyer?.wantMake ?? ""} maxLength={100} placeholder="Gulfstream" /></label>
      <label>Model<input name="wantModel" defaultValue={buyer?.wantModel ?? ""} maxLength={100} placeholder="G550" /></label>
      <label>Budget ceiling (USD)<input name="budgetUsd" defaultValue={buyer?.budgetUsd ?? ""} placeholder="$18.5M" /></label>
      <CoverageFields scope={buyer?.scope ?? "us"}
        us={<>
          <label>Price evidence<select name="priceBasis" defaultValue={buyer?.priceBasis ?? "any"}>
            {Object.entries(priceChoices).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>US state<input name="statePref" defaultValue={buyer?.statePref ?? ""} maxLength={2} pattern="[A-Za-z]{2}" placeholder="FL" /></label>
        </>}
        international={<>
          <CountryField name="countryPref" value={buyer?.countryPref ?? ""} registers={registers} />
          <p className="hint">Registration country, not location. Budgets use estimates only. Unknown prices and ages cannot satisfy a limit.</p>
        </>}
      />
      <label>Max age (years)<input type="number" min="0" name="maxAgeYears" defaultValue={buyer?.maxAgeYears ?? ""} placeholder="10" /></label>
      <div className="full mission-heading">
        <h3>Mission requirements</h3>
        <p className="hint">Set a route or cabin needs to search across models. Use IATA or ICAO airport codes.</p>
      </div>
      <label>From airport<input name="origin" autoComplete="off" defaultValue={buyer?.origin ?? ""} placeholder="TEB" maxLength={4} /></label>
      <label>To airport<input name="destination" autoComplete="off" defaultValue={buyer?.destination ?? ""} placeholder="LHR" maxLength={4} /></label>
      <label>Minimum range (nm)<input type="number" min="1" name="minRangeNm" defaultValue={buyer?.minRangeNm ?? ""} placeholder="3500" /></label>
      <label>Passengers<input type="number" name="minPassengers" min="1" defaultValue={buyer?.minPassengers ?? ""} placeholder="8" /></label>
      <label className="wide">Private notes<input name="notes" defaultValue={buyer?.notes ?? ""} maxLength={2000} /></label>
      <p className="hint full">Range and passenger filters use published model specs. Actual seating, payload and route capability need confirmation.</p>
      <button className="primary-button">{buyer ? "Save changes" : "Save mandate"}</button>
    </ActionForm>
  );
}

export default async function Buyers({ searchParams }: {
  searchParams: Promise<{ buyer?: string; tail?: string; new?: string; page?: string }>;
}) {
  const { org } = await requireSession();
  const params = await searchParams;
  const c = schema.contacts;
  const [clients, contacts, { registers }] = await Promise.all([
    db.select().from(schema.clients).where(eq(schema.clients.organizationId, org.id))
      .orderBy(schema.clients.status, desc(schema.clients.createdAt), schema.clients.name),
    db.select({ id: c.id, name: c.name, company: c.company }).from(c).where(eq(c.organizationId, org.id)).orderBy(c.name),
    registryCoverage(),
  ]);
  const selected = clients.find(row => row.id === params.buyer) ?? clients[0];
  const searched = registers.filter((r) => !selected?.countryPref || matchesCountry(selected.countryPref, r.country));
  const contact = contacts.find(row => row.id === selected?.contactId);
  const focus = typeof params.tail === "string" && (/^[1-9][A-Z0-9]{0,4}$/.test(params.tail) ||
    isInternationalKey(params.tail)) ? params.tail : undefined;
  const page = typeof params.page === "string" && /^[1-9]\d*$/.test(params.page) && Number.isSafeInteger(Number(params.page))
    ? Number(params.page) : 1;
  const results = selected ? await matchesForClient(selected, focus, page) : [];
  const more = results.length > MATCH_PAGE_SIZE;
  const matches = results.slice(0, MATCH_PAGE_SIZE);
  const pageUrl = (p: number) => `/clients?buyer=${selected.id}&page=${p}${focus ? `&tail=${focus}` : ""}#matches`;
  return (
    <div>
      <PageHeader title="Buyers" description="Match a buyer’s mission and budget to aircraft and active listings." />
      <details className="create-panel" open={params.new === "1" || !clients.length}>
        <summary className="primary-button"><Plus />New mandate</summary>
        <MandateForm key={clients.length} contacts={contacts} registers={registers} />
      </details>
      {selected && <div className="split">
        <nav aria-label="Buyer mandates" className="directory surface">
          <div className="panel-heading"><h2>Mandates <span className="count">{clients.length}</span></h2></div>
          {clients.map(c => (
            <Link key={c.id} href={`/clients?buyer=${c.id}#mandate`} aria-current={c.id === selected.id ? "page" : undefined} prefetch={false}>
              <strong>{c.company ?? c.name}</strong>
              <small>{mandateLabel(c)}</small>
              <span>{c.status === "paused" ? "Paused" : c.budgetUsd ? usd(c.budgetUsd) : "Open budget"}</span>
            </Link>
          ))}
        </nav>
        <section className="surface" id="mandate" key={selected.id}>
          <header className="panel-heading">
            <div><h2>{selected.company ?? selected.name}</h2>{selected.company && <p className="hint">{selected.name}</p>}</div>
            <span className={`badge ${selected.status === "active" ? "positive" : ""}`}>{selected.status}</span>
          </header>
          <div className="pad">
            <dl className="facts">
              <div><dt>Aircraft</dt><dd>{[selected.wantMake, selected.wantModel].filter(Boolean).join(" ") || "Any supported type"}</dd></div>
              <div><dt>Budget ceiling</dt><dd>{selected.budgetUsd ? usd(selected.budgetUsd, true) : "Not set"}</dd></div>
              <div><dt>Coverage</dt><dd>{selected.scope === "world" ? selected.countryPref ?? "International (non-US)" : selected.statePref ?? "All US"}</dd></div>
              {selected.routeNm != null && <div><dt>Route</dt><dd>{selected.origin} → {selected.destination}</dd></div>}
              {requiredRange(selected) > 0 && <div><dt>Range floor</dt><dd>{requiredRange(selected).toLocaleString("en-US")} nm</dd></div>}
              {selected.minPassengers != null && <div><dt>Passengers</dt><dd>{selected.minPassengers}+</dd></div>}
              {selected.maxAgeYears != null && <div><dt>Max age</dt><dd>{selected.maxAgeYears} years</dd></div>}
            </dl>
            {selected.routeNm != null && <p className="hint mt-3">{selected.routeNm.toLocaleString("en-US")} nm great-circle distance · OurAirports. The higher of route distance and requested range applies.</p>}
            {selected.notes && <p className="note">{selected.notes}</p>}
            {contact && <Link className="text-link mt-3" href={`/contacts?person=${contact.id}#person`}>
              Contact: {contact.name} <ArrowUpRight />
            </Link>}
            <div className="toolbar mt-4 mb-0">
              <details>
                <summary className="secondary-button">Edit mandate</summary>
                <MandateForm buyer={selected} contacts={contacts} registers={registers} />
              </details>
              <ActionForm action={toggleClientStatus}>
                <input type="hidden" name="id" value={selected.id} />
                <button className="secondary-button">{selected.status === "active" ? "Pause matching" : "Resume matching"}</button>
              </ActionForm>
              <ActionForm action={deleteClient} confirm={`Remove the mandate for ${selected.name}? This cannot be undone.`}>
                <input type="hidden" name="id" value={selected.id} /><button className="danger">Remove</button>
              </ActionForm>
            </div>
          </div>
          <div id="matches" className="panel-heading">
            <h2>Matching aircraft</h2>
            {selected.status === "active" && <span className="hint">{(matches[0]?.total ?? 0).toLocaleString("en-US")} found{(page > 1 || more) && ` · Page ${page}`}</span>}
          </div>
          <div className="pad hint">
            {selected.status === "paused" ? "Matching paused." : <>
                <p>{selected.scope === "world" ? "Historical transfers are not asking prices. Only model estimates can qualify against an international budget."
                  : selected.priceBasis === "confirmed" ? priceChoices.confirmed : selected.priceBasis === "listed" ? priceChoices.listed :
                  "A listing’s ask takes priority over an estimate."} A registration alone does not mean an aircraft is for sale.</p>
                {selected.budgetUsd != null && <p>Unknown prices are excluded from budget searches.</p>}
                {selected.scope === "world" && dataMode() === "registry" && <p>
                  {searched.length ? `Registers searched: ${searched.map((r) => r.country).join(", ")}.` : "No registers loaded for this selection."}
                  {!!registers.length && <> <Link href="/registry?show=sources#registers">Sources and dates</Link></>}
                </p>}
                {(requiredRange(selected) > 0 || selected.minPassengers != null) && <details>
                  <summary>How we check the mission · {models.length} supported models</summary>
                  <p>We screen range and passenger capacity separately. These figures may come from different configurations. Confirm the actual cabin and performance before making a recommendation. This is not flight planning.</p>
                  <p className="mt-2">{models.map(m => m.name).join(" · ")}</p>
                </details>}
              </>}
          </div>
          {selected.status === "active" && !matches.length && <p className="pad">{page > 1
            ? <Link href={pageUrl(1)}>Return to the first page</Link>
            : <>No aircraft meet this mandate. <Link href="/registry">Search the registry</Link></>}</p>}
          {matches.map(row => {
            const value = row.askingUsd ?? row.estimatedValue;
            const tail = row.usRegistration ? `N${row.nNumber}` : row.nNumber;
            const href = row.usRegistration ? `/registry/${tail}` : `/registry?q=${encodeURIComponent(matchKey(row))}&country=${encodeURIComponent(row.country ?? "")}`;
            const transfer = transferLabel(row);
            return (
              <article key={matchKey(row)} className="match-row">
                <div className="between">
                  <Link className="text-link" href={href} prefetch={false}>{tail} <ArrowUpRight /></Link>
                  <strong className="price">{value == null ? "Price unknown" : `${usd(value, row.askingUsd != null)} · ${row.askingUsd != null ? askLabel(row.askConfirmedAt) : estimateBasis(row.compCount)}`}</strong>
                </div>
                  <div><strong>{[row.yearMfr, row.make, row.model].filter(Boolean).join(" ")}</strong>
                  <p className="hint">
                    <RegisterSource source={row.source} registers={registers} />
                    {[row.rawModel !== row.model && row.rawModel, row.registrantName, row.regState ?? row.country]
                      .filter(Boolean).map((text, index) => <span key={index}> · {text}</span>)}
                  </p>
                  {row.source === BRAZIL_SOURCE && (row.maxPassengers || transfer) && <p className="hint">
                    {[row.maxPassengers && `${row.maxPassengers} registered passenger capacity`, transfer].filter(Boolean).join(" · ")}
                  </p>}
                </div>
                <ModelEvidence profile={row.profile} serialRule={row.serialRule} />
                <div className="actions">
                  {selected.budgetUsd != null && value != null && <span className={`badge ${row.askingUsd != null ? "positive" : "neutral"}`}>
                    {row.askingUsd == null ? "Estimated fit" : value === selected.budgetUsd ? "At ceiling" : `${usd(selected.budgetUsd - value)} below ceiling`}
                  </span>}
                  {row.askingUsd == null && row.valueLow != null && row.valueHigh != null &&
                    <span className="hint">{usd(row.valueLow)} to {usd(row.valueHigh)} · {row.compCount ? `${row.valueConfidence} confidence` : "No comparable sales evidence"}</span>}
                  {row.askConfirmedAt && <span className="hint">Confirmed {row.askConfirmedAt.toISOString().slice(0, 10)} · {row.askSource}</span>}
                  {!row.listingUpdatedAt && <span className="hint">Availability unknown</span>}
                  {row.listingUpdatedAt && <span className="hint">Listing updated {observationDate(row.listingUpdatedAt)}</span>}
                  {row.lastSeen && <span className="hint">Last observed {observationDate(row.lastSeen)}</span>}
                </div>
                {row.seller && <p className="hint">Owner call · {observationDate(row.seller.at)} · {row.seller.response === "open" ? "Open to a sale" : "Declined outreach"}</p>}
                <div className="actions">
                  <Link className="secondary-button" href={href} prefetch={false}>View aircraft</Link>
                  {(!row.usRegistration || row.icao24) && <ActionForm action={row.usRegistration ? addToWatch : addWorldToWatch}>
                    <input type="hidden" name={row.usRegistration ? "nNumber" : "aircraftKey"} value={matchKey(row)} />
                    <button className="secondary-button"><BookmarkPlus />Watch</button>
                  </ActionForm>}
                  {row.usRegistration && row.registrantName && row.seller?.response !== "declined" && <ActionForm action={addToContacts}>
                    <input type="hidden" name="nNumber" value={row.nNumber} /><button className="secondary-button"><UserPlus />Add owner</button>
                  </ActionForm>}
                </div>
              </article>
            );
          })}
          {selected.status === "active" && (page > 1 || more) && <nav className="actions pad" aria-label="Matching aircraft pages">
            {page > 1 && <Link className="secondary-button" prefetch={false} href={pageUrl(page - 1)}>Previous</Link>}
            {more && <Link className="secondary-button" prefetch={false} href={pageUrl(page + 1)}>Next matches</Link>}
          </nav>}
        </section>
      </div>}
    </div>
  );
}
