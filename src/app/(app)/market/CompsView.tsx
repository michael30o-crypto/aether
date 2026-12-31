import { desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { usd } from "@/lib/money";
import { workspaceComparables } from "@/lib/valuation";
import { ActionForm } from "@/components/Feedback";
import Collapse from "@/components/Collapse";
import { addComp, deleteComp } from "../comps/actions";
import ImportForm from "../comps/ImportForm";

type Comp = typeof schema.marketComps.$inferSelect;
const aircraft = (row: Comp) => `${row.make} ${row.model}`;

function median(rows: Comp[]) {
  if (!rows.length) return "—";
  const sorted = rows.map(c => c.priceUsd).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return usd(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2, true);
}

export default async function CompsView({ type }: { type?: string }) {
  const { org } = await requireSession();
  const comps = await db.select().from(schema.marketComps)
    .where(workspaceComparables(org.id))
    .orderBy(desc(schema.marketComps.observedAt), desc(schema.marketComps.createdAt)).limit(300);
  const types = [...new Set(comps.map(aircraft))].sort();
  const selected = type && types.includes(type) ? type : "";
  const rows = selected ? comps.filter(c => aircraft(c) === selected) : comps;
  const group = selected || (rows.length ? aircraft(rows[0]) : "");
  const focus = rows.filter(c => aircraft(c) === group);
  const latest = focus.slice(0, 6);
  const highest = Math.max(...latest.map(c => c.priceUsd), 1);
  return (
    <div>
      <div className="toolbar">
        <Collapse label="Add comparable">
          <ActionForm action={addComp} className="editor surface" reset>
            <label>Make<input name="make" required maxLength={100} /></label>
            <label>Model<input name="model" required maxLength={100} /></label>
            <label>Year built<input name="yearMfr" inputMode="numeric" pattern="[0-9]{4}" /></label>
            <label>Price (USD)<input name="priceUsd" required placeholder="$14.8M" /></label>
            <label>Price type<select name="priceType"><option value="asking">Asking</option><option value="sold">Sold</option></select></label>
            <label>Source<select name="source">
              <option value="manual">Manual</option><option value="controller">Controller</option>
              <option value="jetnet">JETNET</option><option value="amstat">AMSTAT</option>
              <option value="vref">VREF</option><option value="broker-report">Broker report</option>
            </select></label>
            <label>Date observed<input name="observedAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></label>
            <label>Source reference<input name="sourceRef" placeholder="URL, report ID or serial" /></label>
            <button className="primary-button">Save comparable</button>
          </ActionForm>
        </Collapse>
        <Collapse label="Bulk import" tone="hint"><ImportForm /></Collapse>
        <Collapse label="How estimates work" tone="hint">
          <p className="surface pad hint">Estimates combine model and age assumptions with your recorded prices. Recent sales have more weight than older asks. An estimate is not a seller-confirmed price. Check each source and its date before relying on it.</p>
        </Collapse>
      </div>
      {focus.length > 0 && <section className="surface market-snapshot">
        <div className="panel-heading">
          <h2>{group}</h2>
          <form method="get" className="actions max-w-full">
            <input type="hidden" name="tab" value="comps" />
            <select className="w-auto" aria-label="Filter by model" name="type" defaultValue={selected}>
              <option value="">All comparables</option>
              {types.map(name => <option key={name}>{name}</option>)}
            </select>
            <button className="secondary-button">Apply</button>
          </form>
        </div>
        <dl className="facts">
          <div><dt>Median ask</dt><dd>{median(focus.filter(r => r.priceType === "asking"))}</dd></div>
          <div><dt>Median sale</dt><dd>{median(focus.filter(r => r.priceType === "sold"))}</dd></div>
          <div><dt>Model observations</dt><dd>{focus.length}</dd></div>
        </dl>
        <div className="price-bars">
          {latest.map(item => <div key={item.id}>
            <time>{item.observedAt.toISOString().slice(0, 10)}</time>
            <i className={item.priceType} style={{ width: `${100 * item.priceUsd / highest}%` }} />
            <strong>{usd(item.priceUsd)} <span className="sr-only">{item.priceType}</span></strong>
          </div>)}
          <p className="hint">Latest {latest.length} for this model · <span className="text-acc">Asking</span> / <span className="price">Sold</span>. Based on your latest {comps.length} observations.</p>
        </div>
      </section>}
      <section className="surface data-scroll">
        <div className="panel-heading"><h2>Recorded prices <span className="count">{rows.length}</span></h2></div>
        {!rows.length ? <p className="pad hint">Add a comparable or paste a list of prices. Without market observations, estimates use baseline curves.</p> :
          <table className="records" aria-label="Recorded comparables">
            <thead><tr>{["Aircraft", "Year", "Price", "Kind", "Source", "Observed", "Actions"].map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr key={row.id}>
              <td>{aircraft(row)}</td>
              <td data-label="Year">{row.yearMfr ?? "—"}</td>
              <td data-label="Price">{usd(row.priceUsd, true)}</td>
              <td data-label="Kind"><span className={`badge ${row.priceType === "sold" ? "attention" : ""}`}>{row.priceType}</span></td>
              <td data-label="Source"><span>{row.source}{row.sourceRef && <small className="block text-dim">{row.sourceRef}</small>}</span></td>
              <td data-label="Observed">{row.observedAt.toISOString().slice(0, 10)}</td>
              <td><ActionForm action={deleteComp} confirm="Remove this price from your comparables?">
                <input type="hidden" name="id" value={row.id} />
                <button className="danger">Remove</button>
              </ActionForm></td>
            </tr>)}</tbody>
          </table>}
      </section>
    </div>
  );
}
