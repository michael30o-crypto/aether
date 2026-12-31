"use server";

import { and, eq, gt } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { buildSignRequestEmail, emailEnabled, sendEmail } from "@/lib/email";
import { cutoff, makeLinkToken, requestDocument, SIGN_DAYS, signingEnabled } from "@/lib/public-links";
import { takeSlot } from "@/lib/limits";

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB — an LOI, not a spec book
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Load an LOI and mint a public signing link for one signer. */
export async function createSignatureRequest(formData: FormData) {
  const { org, user } = await requireSession();
  if (!signingEnabled()) return { error: "Signature requests are disabled for this deployment." };

  const file = formData.get("file");
  const title = String(formData.get("title") ?? "").trim();
  const signerName = String(formData.get("signerName") ?? "").trim();
  const signerEmail = String(formData.get("signerEmail") ?? "").trim() || null;
  const message = String(formData.get("message") ?? "").trim() || null;
  const dealIdRaw = String(formData.get("dealId") ?? "").trim();

  if (!(file instanceof File) || file.size === 0 || !signerName) return { error: "Choose a file and enter the signer's name." };
  if (file.size > MAX_BYTES) return { error: "Choose a document no larger than 10 MB." };
  if (signerEmail && !z.email().safeParse(signerEmail).success) return { error: "Check the signer's email." };
  if (signerName.length > 160 || title.length > 200 || (message?.length ?? 0) > 2000)
    return { error: "Shorten the signer name, document title or message." };
  if (!(await takeSlot("documents", user.id, 15, 60))) return { error: "Wait a minute before creating another link." };

  // Only attach to a deal that actually belongs to this org.
  let dealId: string | null = null;
  if (dealIdRaw) {
    if (!UUID_RE.test(dealIdRaw)) return { error: "Select a valid deal." };
    const [deal] = await db
      .select({ id: schema.deals.id })
      .from(schema.deals)
      .where(
        and(
          eq(schema.deals.id, dealIdRaw),
          eq(schema.deals.organizationId, org.id),
        ),
      )
      .limit(1);
    if (!deal) return { error: "That deal is no longer available." };
    dealId = deal.id;
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const isPdf = /\.pdf$/i.test(file.name);
  if (isPdf ? buf.subarray(0, 5).toString() !== "%PDF-" : !/\.(txt|md)$/i.test(file.name) || buf.includes(0)) {
    return { error: "Upload a PDF, plain text or Markdown document." };
  }

  await db.transaction(async (tx) => {
    const [doc] = await tx.insert(schema.documents).values({
      organizationId: org.id,
      dealId,
      title: title || file.name.replace(/\.[^.]+$/, ""),
      fileName: file.name,
      mimeType: isPdf ? "application/pdf" : "text/plain",
      fileData: buf.toString("base64"),
    })
    .returning({ id: schema.documents.id });
    await tx.insert(schema.signatureRequests).values({
      organizationId: org.id, documentId: doc.id, token: makeLinkToken(), signerName, signerEmail, message,
    });
  });

  revalidatePath("/closing");
  return { ok: "Link created. Copy it from the requests below." };
}

/** Kill a pending link — the signing page goes dark immediately. */
export async function revokeSignatureRequest(formData: FormData) {
  const { org } = await requireSession();
  const id = String(formData.get("id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Select a signature request." };
  const [removed] = await db
    .update(schema.signatureRequests)
    .set({ status: "revoked" })
    .where(
      and(
        eq(schema.signatureRequests.id, id),
        eq(schema.signatureRequests.organizationId, org.id),
        eq(schema.signatureRequests.status, "pending"),
      ),
    ).returning({ id: schema.signatureRequests.id });

  if (!removed) return { error: "This request is no longer pending." };
  revalidatePath("/closing");
  return { ok: "Link revoked." };
}

/** Email the signing link to the signer (requires RESEND_API_KEY). */
export async function emailSignatureRequest(formData: FormData) {
  const { org, user } = await requireSession();
  const id = String(formData.get("id") ?? "");
  if (!UUID_RE.test(id) || !signingEnabled() || !emailEnabled() || !process.env.APP_URL)
    return { error: "Email delivery isn't available. Copy the link instead." };

  const [row] = await db
    .select({ req: schema.signatureRequests, title: schema.documents.title })
    .from(schema.signatureRequests)
    .innerJoin(
      schema.documents,
      requestDocument,
    )
    .where(
      and(
        eq(schema.signatureRequests.id, id),
        eq(schema.signatureRequests.organizationId, org.id),
        eq(schema.signatureRequests.status, "pending"),
        gt(schema.signatureRequests.createdAt, cutoff(SIGN_DAYS)),
      ),
    )
    .limit(1);
  if (!row?.req.signerEmail) return { error: "The request needs a valid recipient and an active link." };
  if (!(await takeSlot("send", user.id, 10, 60))) return { error: "Wait a minute before sending more invitations." };
  const base = new URL(process.env.APP_URL).origin;

  const error = await sendEmail(
    buildSignRequestEmail({
      to: row.req.signerEmail,
      signerName: row.req.signerName,
      docTitle: row.title,
      signUrl: `${base}/sign/${row.req.token}`,
      message: row.req.message,
      orgName: org?.name ?? "Your broker",
    }),
  );
  if (error) return { error };

  revalidatePath("/closing");
  return { ok: "Invitation accepted by the mail provider." };
}
