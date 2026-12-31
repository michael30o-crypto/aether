"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { createHash } from "node:crypto";
import { activeRequest, consentVersion, requestDocument, signingEnabled } from "@/lib/public-links";
import { takeSlot } from "@/lib/limits";

export type SignState = { ok: boolean; error: string | null };

/** Public server action — the client signs the LOI through their link. */
export async function submitSignature(
  _prev: SignState,
  formData: FormData,
): Promise<SignState> {
  const token = String(formData.get("token") ?? "");
  const signedName = String(formData.get("signedName") ?? "").trim();
  const signatureData = String(formData.get("signatureData") ?? "");
  const agreed = formData.get("agree") === "on";

  if (!signingEnabled() || !/^[A-Za-z0-9_-]{20,64}$/.test(token))
    return { ok: false, error: "Invalid signing link." };
  if (!signedName || signedName.length > 160)
    return { ok: false, error: "Type your full legal name." };
  if (!agreed)
    return {
      ok: false,
      error: "You must agree to sign this document electronically.",
    };
  if (!signatureData.startsWith("data:image/png;base64,iVBORw0KGgo"))
    return { ok: false, error: "Draw your signature in the box." };
  if (signatureData.length > 500_000)
    return { ok: false, error: "Signature image is too large — clear and try again." };

  const match = and(activeRequest(token), eq(schema.signatureRequests.status, "pending"));
  const [req] = await db
    .select({ signer: schema.signatureRequests.signerName, file: schema.documents.fileData })
    .from(schema.signatureRequests)
    .innerJoin(schema.documents, requestDocument)
    .where(match)
    .limit(1);
  if (!req)
    return { ok: false, error: "This signing link is no longer active." };

  if (!(await takeSlot("signature", token, 8, 600)))
    return { ok: false, error: "Too many submissions. Try again in 10 minutes." };
  if (req.signer.trim().toLowerCase() !== signedName.toLowerCase())
    return { ok: false, error: "Use the name on your invitation or ask the broker to correct it." };
  const [signed] = await db
    .update(schema.signatureRequests)
    .set({
      status: "signed",
      signatureData,
      signedName,
      signedAt: new Date(),
      consentVersion,
      signedDocumentHash: createHash("sha256").update(Buffer.from(req.file, "base64")).digest("hex"),
    })
    .where(and(activeRequest(token), eq(schema.signatureRequests.status, "pending")))
    .returning({ id: schema.signatureRequests.id });
  if (!signed) return { ok: false, error: "This signing link is no longer active." };

  revalidatePath(`/sign/${token}`);
  revalidatePath("/closing");
  return { ok: true, error: null };
}
