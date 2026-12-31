import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { FileSignature, Mail } from "lucide-react";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { emailEnabled } from "@/lib/email";
import { expiresOn, requestDocument, SIGN_DAYS, signingEnabled } from "@/lib/public-links";
import { observationDate } from "@/lib/signals";
import { ActionForm } from "@/components/Feedback";
import { createSignatureRequest, emailSignatureRequest, revokeSignatureRequest } from "../esign/actions";
import CopyLink from "../esign/CopyLink";

export default async function ESignView({ deal }: { deal?: string }) {
  const { org } = await requireSession();
  const req = schema.signatureRequests;
  const doc = schema.documents;
  const d = schema.deals;
  const [requests, deals] = await Promise.all([
    db.select({
      id: req.id, token: req.token, status: req.status, signer: req.signerName, email: req.signerEmail,
      created: req.createdAt, signed: req.signedAt, name: req.signedName, views: req.views, lastViewed: req.lastViewedAt,
      title: doc.title, file: doc.fileName, deal: doc.dealId,
    }).from(req).innerJoin(doc, requestDocument)
      .where(eq(req.organizationId, org.id)).orderBy(desc(req.createdAt)),
    db.select({ id: d.id, title: d.title, stage: d.stage }).from(d)
      .where(eq(d.organizationId, org.id)).orderBy(desc(d.updatedAt)),
  ]);
  const selected = deals.find(item => item.id === deal);
  const rows = selected ? requests.filter(r => r.deal === selected.id) : requests;
  const available = signingEnabled();
  const now = new Date();
  return (
    <div className="stack">
      {deals.length > 0 && <form method="get" className="actions">
        <input type="hidden" name="tab" value="esign" />
        <select className="w-full sm:w-80" name="deal" aria-label="Filter by deal" defaultValue={selected?.id ?? ""}>
          <option value="">All deals</option>
          {deals.map(item => <option key={item.id} value={item.id}>{item.title} · {item.stage}</option>)}
        </select>
        <button className="secondary-button">Filter</button>
        {selected && <Link href={`/pipeline?view=list#deal-${selected.id}`} className="text-link">View deal</Link>}
      </form>}
      {available ? (
        <details open={!rows.length} key={selected?.id ?? "all"}>
          <summary className="primary-button"><FileSignature />Request a signature</summary>
          <ActionForm action={createSignatureRequest} className="editor surface" reset>
            <p className="full text-warn">Test documents only. Anyone with the link can view and sign for {SIGN_DAYS} days. The link does not verify identity.</p>
            <label className="wide">Document (PDF, TXT or MD · 10 MB max)
              <input type="file" name="file" accept=".pdf,.txt,.md" required />
            </label>
            <label>Title<input name="title" maxLength={200} placeholder="Letter of intent" /></label>
            <label>Attach to deal
              <select name="dealId" defaultValue={selected?.id ?? ""}>
                <option value="">No deal</option>
                {deals.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
            <label>Signer’s legal name<input name="signerName" maxLength={160} required /></label>
            <label>Signer’s email (optional)<input name="signerEmail" type="email" /></label>
            <label className="wide">Message (optional)<input name="message" maxLength={2000} /></label>
            <button className="primary-button">Create sign link</button>
            <p className="hint full">Creating a link does not send an email. {emailEnabled() ? "Review the recipient before sending." : "Copy the link and share it privately."}</p>
          </ActionForm>
        </details>
      ) : <div className="surface pad">Signing is disabled. Existing records remain available to your team.</div>}
      <section className="surface">
        <div className="panel-heading"><h2>Signature requests</h2><span className="hint">{rows.filter(r => r.status === "signed").length} signed · {rows.length} total</span></div>
        {!rows.length && <div className="empty"><FileSignature /><h3>No requests yet</h3>
          <p>Requests, views and signatures will appear here.</p></div>}
        {rows.map(row => {
          const expires = expiresOn(row.created, SIGN_DAYS);
          const accessible = available && row.status !== "revoked" && now < expires;
          const status = row.status === "pending" && now >= expires ? "expired" : row.status;
          const attached = deals.find(item => item.id === row.deal);
          return (
            <article key={row.id} className="match-row">
              <div className="between">
                <div><h3>{row.title}</h3><p className="hint">{row.file}{attached && ` · ${attached.title}`}</p></div>
                <span className={`badge ${status === "signed" ? "positive" : status === "pending" ? "attention" : "neutral"}`}>{status}</span>
              </div>
              <p>{row.signer} {row.email && <span className="hint">· {row.email}</span>}</p>
              <p className="hint">Created {observationDate(row.created)} · {row.views ? `Last viewed ${observationDate(row.lastViewed)} (${row.views} views)` : "Not opened"}
                {row.signed && ` · Signed by ${row.name} on ${observationDate(row.signed)}`}
                {accessible && ` · Expires ${observationDate(expires)}`}</p>
              <div className="actions">
                {accessible && <a href={`/sign/${row.token}`} rel="noreferrer" target="_blank" className="secondary-button">Open document</a>}
                {accessible && status === "pending" && <>
                  <CopyLink path={`/sign/${row.token}`} />
                  {emailEnabled() && row.email && <ActionForm action={emailSignatureRequest} confirm={`Email the signature link to ${row.email}?`}>
                    <input type="hidden" name="id" value={row.id} />
                    <button className="secondary-button"><Mail />Email link</button>
                  </ActionForm>}
                  <ActionForm action={revokeSignatureRequest} confirm="Revoke this link? The recipient will lose access.">
                    <input type="hidden" name="id" value={row.id} />
                    <button className="danger">Revoke</button>
                  </ActionForm>
                </>}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
