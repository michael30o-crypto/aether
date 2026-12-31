"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { autoAdvanceCallStep } from "@/lib/sequences";
import { z } from "zod";

const OUTCOMES = ["connected", "voicemail", "no-answer", "not-interested"] as const;

/** Log a call outcome against a contact, optionally scheduling a follow-up. */
export async function logCall(formData: FormData) {
  const { org } = await requireSession();
  const contactId = String(formData.get("contactId") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const response = String(formData.get("sellerResponse") ?? "");
  const followUp = String(formData.get("followUp") ?? "").trim(); // yyyy-mm-dd

  if (!z.uuid().safeParse(contactId).success || !z.enum(OUTCOMES).safeParse(outcome).success)
    return { error: "Choose a contact and call outcome." };
  if (followUp && !z.iso.date().safeParse(followUp).success) return { error: "Enter a valid follow-up date." };
  if (note.length > 2000) return { error: "Keep call notes under 2,000 characters." };
  if (response && (!["open", "declined"].includes(response) ||
      (outcome !== "connected" && !(response === "declined" && outcome === "not-interested"))))
    return { error: "Record owner feedback only for a connected call. Check your outcome." };

  const [contact] = await db
    .select({ id: schema.contacts.id, organizationId: schema.contacts.organizationId, tail: schema.contacts.registryNNumber })
    .from(schema.contacts)
    .where(
      and(
        eq(schema.contacts.id, contactId),
        eq(schema.contacts.organizationId, org.id),
      ),
    )
    .limit(1);
  if (!contact) return { error: "This contact is no longer available." };
  if (response && !contact.tail) return { error: "Seller feedback requires a linked aircraft." };

  const followUpAt = followUp ? new Date(`${followUp}T09:00:00Z`) : null;
  const declined = response === "declined" || outcome === "not-interested";
  await db.transaction(async (tx) => {
    await tx.insert(schema.callLogs).values({
      organizationId: contact.organizationId, contactId, outcome: declined ? "not-interested" : outcome,
      sellerResponse: contact.tail && declined ? "declined" : response || null,
      note: note || null, followUpAt,
    });
    if (declined) {
      const e = schema.sequenceEnrollments;
      await tx.update(e).set({ status: "stopped", updatedAt: new Date() })
        .where(and(eq(e.organizationId, org.id), eq(e.contactId, contactId), eq(e.status, "active")));
    } else {
      await autoAdvanceCallStep(org.id, contactId, tx);
    }
  });

  revalidatePath("/prospect");
  revalidatePath("/sequences");
  revalidatePath("/contacts");
  revalidatePath("/clients");
  revalidatePath("/");
  return { ok: followUpAt ? "Call logged and follow-up saved." : "Call logged." };
}
