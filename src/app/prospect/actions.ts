"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { autoAdvanceCallStep } from "@/lib/sequences";

const OUTCOMES = ["connected", "voicemail", "no-answer", "not-interested"] as const;

/** Log a call outcome against a contact, optionally scheduling a follow-up. */
export async function logCall(formData: FormData) {
  const contactId = String(formData.get("contactId") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  const followUp = String(formData.get("followUp") ?? "").trim(); // yyyy-mm-dd

  if (!contactId || !OUTCOMES.includes(outcome as (typeof OUTCOMES)[number]))
    return;

  const [contact] = await db
    .select({ id: schema.contacts.id, organizationId: schema.contacts.organizationId })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, contactId))
    .limit(1);
  if (!contact) return;

  const followUpAt = /^\d{4}-\d{2}-\d{2}$/.test(followUp)
    ? new Date(`${followUp}T09:00:00`)
    : null;

  await db.insert(schema.callLogs).values({
    organizationId: contact.organizationId,
    contactId,
    outcome,
    note: note || null,
    followUpAt,
  });

  // Module 09: logging a call completes any due call-step for this contact.
  await autoAdvanceCallStep(contactId);

  revalidatePath("/prospect");
  revalidatePath("/sequences");
}
