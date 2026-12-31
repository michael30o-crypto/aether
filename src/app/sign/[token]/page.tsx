import { eq, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { CheckCircle2, ExternalLink } from "lucide-react";
import { db, schema } from "@/db";
import { activeRequest, requestDocument, expiresOn, SIGN_DAYS, signingEnabled } from "@/lib/public-links";
import { observationDate } from "@/lib/signals";
import Brand from "@/components/Brand";
import SignForm from "./SignForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review document" };

export default async function SignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!signingEnabled() || token.length > 64) notFound();
  const s = schema.signatureRequests;
  const [row] = await db.select({ req: s, doc: schema.documents, broker: schema.organizations.name })
    .from(s).innerJoin(schema.documents, requestDocument)
    .innerJoin(schema.organizations, eq(s.organizationId, schema.organizations.id))
    .where(activeRequest(token)).limit(1);
  if (!row) notFound();
  const { req, doc, broker } = row;
  const [recorded] = await db.update(s).set({ views: sql`${s.views} + 1`, lastViewedAt: new Date() })
    .where(activeRequest(token)).returning({ id: s.id });
  if (!recorded) notFound();
  const url = `/sign/${token}/file`;
  return (
    <main className="public-document">
      <header className="between"><Brand /><span className="badge attention">Test document</span></header>
      <h1>{req.status === "signed" ? "Signature recorded" : "Review and sign"}</h1>
      <p>For {req.signerName} · Prepared by {broker}</p>
      {req.message && <p className="note">{req.message}</p>}
      <div className="sign-layout">
        <section className="surface">
          <div className="panel-heading">
            <h2>{doc.title}</h2>
            <a className="text-link" href={url} target="_blank" rel="noreferrer">Open original <ExternalLink /></a>
          </div>
          {doc.mimeType === "application/pdf" ? (
            <iframe src={url} title={doc.title} className="pdf-preview" />
          ) : <pre className="paper">{Buffer.from(doc.fileData, "base64").toString("utf-8")}</pre>}
        </section>
        <aside className="surface pad">
          {req.status === "signed" ? <>
            <div className="actions text-good"><CheckCircle2 /><h2>Signed</h2></div>
            <p className="note">{req.signedName ?? req.signerName} · {observationDate(req.signedAt)}</p>
            {req.signatureData && (
              // eslint-disable-next-line @next/next/no-img-element -- Signature is an inline PNG.
              <img src={req.signatureData} alt="Recorded signature" className="my-4 w-full rounded bg-white" />
            )}
            {req.signedDocumentHash && <details>
              <summary>Original document fingerprint</summary>
              <p className="note font-mono">SHA-256: {req.signedDocumentHash}</p>
            </details>}
          </> : <SignForm token={token} />}
          <p className="hint mt-4">Link expires {observationDate(expiresOn(req.createdAt, SIGN_DAYS))}. This pilot does not verify signer identity.</p>
        </aside>
      </div>
    </main>
  );
}
