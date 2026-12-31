import Link from "next/link";
import { and, desc, eq, ilike, isNotNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { containsText, identifyModel, modelFilter } from "@/lib/aircraft-models";
import { internationalFields } from "@/lib/clients";
import { BRAZIL_SOURCE, BRAZIL_URL } from "@/lib/international";
import { requireSession } from "@/lib/session";

export default async function TransfersView({ params }: { params: Record<string, string | undefined> }) {
  await requireSession();
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const currency = params.currency === "USD" || params.currency === "BRL" ? params.currency : "";
  const page =
    typeof params.page === "string" && /^[1-9]\d{0,5}$/.test(params.page) ? Number(params.page) : 1;
  const pageSize = 25;
  const w = schema.worldAircraft;
  const rows = await db
    .select({
      id: w.id,
      tail: w.registration,
      make: w.manufacturer,
      model: w.model,
      serial: w.serialNumber,
      year: w.built,
      currency: w.saleCurrency,
      amount: w.saleCents,
      date: w.saleDate,
      total: sql<number>`(count(*) over())::int`,
    })
    .from(w)
    .where(
      and(
        eq(w.source, BRAZIL_SOURCE),
        isNotNull(w.saleDate),
        isNotNull(w.saleCents),
        currency ? eq(w.saleCurrency, currency) : undefined,
        q
          ? or(
              ilike(w.registration, containsText(q)),
              ilike(w.manufacturer, containsText(q)),
              modelFilter(internationalFields, q),
            )
          : undefined,
      ),
    )
    .orderBy(desc(w.saleDate), w.registration)
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const url = (p: number) =>
    `/market?${new URLSearchParams({ tab: "transfers", page: String(p), q, currency })}`;
  return (
    <div className="stack">
      <div className="surface pad">
        <h2>Reported transfers · Brazil</h2>
        <p className="note">
          <a href={BRAZIL_URL} target="_blank" rel="noreferrer">
            ANAC RAB
          </a>{" "}
          reports the last transfer amount and filing date where available. These may include partial or
          nominal transfers. They are not current asks or verified sale comparables. Aether does not convert
          currencies or automatically use these prices in estimates.
        </p>
        <form method="get" className="actions mt-4">
          <input type="hidden" name="tab" value="transfers" />
          <label>
            Registration, make or model
            <input name="q" type="search" maxLength={100} defaultValue={q} />
          </label>
          <label>
            Original currency
            <select name="currency" defaultValue={currency}>
              <option value="">All currencies</option>
              <option>BRL</option>
              <option>USD</option>
            </select>
          </label>
          <button className="primary-button">Filter transfers</button>
        </form>
      </div>
      <section className="surface data-scroll">
        <div className="panel-heading">
          <h2>
            Transfers <span className="count">{rows[0]?.total.toLocaleString("en-US") ?? 0}</span>
          </h2>
          <span className="hint">Page {page}</span>
        </div>
        {rows.length ? (
          <table className="records" aria-label="Reported transfers">
            <thead>
              <tr>
                <th>Registration</th>
                <th>Aircraft</th>
                <th>Year</th>
                <th>Filed</th>
                <th>Reported amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const type = identifyModel(row.make, row.model, row.serial);
                return (
                  <tr key={row.id}>
                    <td>
                      <Link
                        className="text-link"
                        prefetch={false}
                        href={`/registry?country=Brazil&q=${row.tail}`}
                      >
                        {row.tail}
                      </Link>
                    </td>
                    <td data-label="Aircraft">
                      {row.make} {type.name}
                      {type.serialRule && " · Verify variant"}
                    </td>
                    <td data-label="Year">{row.year ?? "—"}</td>
                    <td data-label="Filed">{row.date}</td>
                    <td data-label="Amount" className="price">
                      {row.currency} {row.amount != null && (row.amount / 100).toLocaleString("en-US")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="pad hint">
            No dated transfers match these filters. Check registry coverage or try another model.
          </p>
        )}
      </section>
      <nav className="actions" aria-label="Transfer pages">
        {page > 1 && (
          <Link href={url(page - 1)} className="secondary-button">
            Previous
          </Link>
        )}
        {page * pageSize < rows[0]?.total && (
          <Link href={url(page + 1)} className="secondary-button">
            Next
          </Link>
        )}
      </nav>
    </div>
  );
}
