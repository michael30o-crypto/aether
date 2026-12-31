import Link from "next/link";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { ArrowUpRight, Mail, Phone, Plus } from "lucide-react";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { observationDate } from "@/lib/signals";
import { mandateLabel } from "@/lib/clients";
import { ActionForm } from "@/components/Feedback";
import LogCall from "@/components/LogCall";
import PageHeader from "@/components/PageHeader";
import { createDeal } from "../pipeline/actions";
import { saveContact } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Contacts" };

function ContactEditor({ person }: { person?: typeof schema.contacts.$inferSelect }) {
  return (
    <ActionForm action={saveContact} className="editor surface" reset>
      {person && <input type="hidden" name="id" value={person.id} />}
      <label>Name<input name="name" defaultValue={person?.name} required maxLength={200} /></label>
      <label>Type<select name="kind" defaultValue={person?.kind ?? "owner"}>
        <option value="owner">Owner</option><option value="operator">Operator</option>
        <option value="buyer">Buyer</option><option value="broker">Broker</option>
      </select></label>
      <label>Company<input name="company" maxLength={200} defaultValue={person?.company ?? ""} /></label>
      <label>Email<input name="email" type="email" defaultValue={person?.email ?? ""} /></label>
      <label>Phone<input name="phone" type="tel" defaultValue={person?.phone ?? ""} /></label>
      <label className="full">Private notes<textarea name="notes" rows={3} maxLength={2000} defaultValue={person?.notes ?? ""} /></label>
      <button className="primary-button">{person ? "Save changes" : "Save contact"}</button>
    </ActionForm>
  );
}

export default async function Contacts({ searchParams }: {
  searchParams: Promise<{ q?: string; person?: string }>;
}) {
  const { org } = await requireSession();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const c = schema.contacts;
  const scoped = eq(c.organizationId, org.id);
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await db.select().from(c).where(and(scoped, q ? or(
    ilike(c.name, like), ilike(c.email, like), ilike(c.company, like),
    eq(c.registryNNumber, q.toUpperCase().replace(/^N/, "")),
  ) : undefined)).orderBy(desc(c.createdAt), c.name).limit(200);
  const id = z.uuid().safeParse(params.person);
  const person = id.success
    ? rows.find(r => r.id === id.data) ?? (await db.select().from(c).where(and(scoped, eq(c.id, id.data))).limit(1))[0]
    : rows[0];
  const calls = schema.callLogs;
  const deals = schema.deals;
  const clients = schema.clients;
  const [history, [deal], mandates] = person ? await Promise.all([
    db.select().from(calls).where(and(eq(calls.organizationId, org.id), eq(calls.contactId, person.id)))
      .orderBy(desc(calls.createdAt), desc(calls.id)).limit(20),
    db.select().from(deals).where(and(eq(deals.organizationId, org.id), eq(deals.contactId, person.id))).limit(1),
    db.select().from(clients)
      .where(and(eq(clients.organizationId, org.id), eq(clients.contactId, person.id))),
  ]) : [[], [], []];
  const next = history[0]?.followUpAt;
  return (
    <div>
      <PageHeader title="Contacts" description="Owners, buyers and the last conversation behind each deal."
        actions={<Link href="/registry" className="secondary-button">Add from registry <ArrowUpRight /></Link>} />
      <details className="create-panel">
        <summary className="primary-button"><Plus />New contact</summary>
        <ContactEditor />
      </details>
      <div className="split">
        <div className="directory contact-list surface">
          <form method="get" className="pad">
            <label>Find contacts<input name="q" type="search" defaultValue={q} placeholder="Name, company or tail" /></label>
            <div className="actions mt-2">
              <button className="secondary-button">Search</button>
              {q && <Link href="/contacts" className="text-link">Clear</Link>}
            </div>
          </form>
          <div className="panel-heading"><h2>Contacts <span className="count">{rows.length}{rows.length === 200 ? "+" : ""}</span></h2></div>
          <nav aria-label="Contacts">
            {rows.map(row => (
              <Link key={row.id} href={`/contacts?person=${row.id}&q=${encodeURIComponent(q)}#person`} prefetch={false}
                aria-current={row.id === person?.id ? "page" : undefined}>
                <strong>{row.name}</strong>
                <small>{row.company ?? row.verifiedSource ?? "Manual entry"}</small>
                <span>{row.registryNNumber ? `N${row.registryNNumber}` : row.kind}</span>
              </Link>
            ))}
          </nav>
          {rows.length === 200 && <p className="hint pad">Latest 200 shown. Search to narrow results.</p>}
        </div>
        {person ? (
          <section className="surface" key={person.id} id="person">
            <div className="panel-heading">
              <div><h2>{person.name}</h2>
                <p className="hint">{[person.company, person.city, person.state, person.country].filter(Boolean).join(" · ")}</p>
              </div>
              <span className="badge">{person.verifiedSource ?? "Manual entry"}</span>
            </div>
            <div className="pad">
              <dl className="facts">
                <div><dt>Relationship</dt><dd className="capitalize">{person.kind}</dd></div>
                {person.registryNNumber && <div><dt>Aircraft</dt><dd>
                  <Link className="text-link" href={`/registry/N${person.registryNNumber}`}>N{person.registryNNumber}<ArrowUpRight /></Link>
                </dd></div>}
                <div><dt>Next call</dt><dd>{next?.toISOString().slice(0, 10) ?? "Not scheduled"}</dd></div>
              </dl>
              {person.notes && <p className="note">{person.notes}</p>}
              {mandates.map(m => <div key={m.id}>
                <Link className="text-link mt-3" href={`/clients?buyer=${m.id}#mandate`}>
                  {m.name} · {mandateLabel(m)} mandate <ArrowUpRight />
                </Link>
              </div>)}
              <div className="actions mt-4">
                {person.phone && <a className="secondary-button" href={`tel:${person.phone}`}><Phone />{person.phone}</a>}
                {person.email && <a className="secondary-button" href={`mailto:${person.email}`}><Mail />Email</a>}
                {deal ? <Link className="primary-button" href={`/pipeline?view=list#deal-${deal.id}`}>View deal <ArrowUpRight /></Link> :
                  <ActionForm action={createDeal}><input type="hidden" name="contactId" value={person.id} />
                    <button className="primary-button"><Plus />Open deal</button>
                  </ActionForm>}
              </div>
              <div className="toolbar mt-4">
                <details><summary className="secondary-button">Log call</summary><LogCall contactId={person.id} tail={person.registryNNumber} /></details>
                <details><summary className="secondary-button">Edit contact details</summary><ContactEditor person={person} /></details>
              </div>
            </div>
            <div className="panel-heading"><h2>Recent calls</h2></div>
            {history?.length ? history.map(call => (
              <article className="pad border-b border-line last:border-0" key={call.id}>
                <div className="between"><strong className="capitalize">{call.outcome.replaceAll("-", " ")}</strong>
                  <time className="hint">{observationDate(call.createdAt)}</time></div>
                {call.sellerResponse && <p className="hint">Owner response: {call.sellerResponse === "open" ? "Open to a sale" : "Declined outreach"}</p>}
                {call.note && <p className="mt-1 text-mut">{call.note}</p>}
              </article>
            )) : <p className="pad hint">No calls recorded for this contact.</p>}
          </section>
        ) : (
          <div className="surface empty"><h2>{q ? "No matching contacts" : "No contact selected"}</h2>
            <p>{q ? "Try a name, company or registration." : "Add a new contact or choose an owner from a US registration."}</p>
          </div>
        )}
      </div>
    </div>
  );
}
