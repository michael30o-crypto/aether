"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { STAGES } from "./stages";

/** Open a deal from a contact. Aircraft pulled from the contact's notes. */
export async function createDeal(formData: FormData) {
  const contactId = String(formData.get("contactId") ?? "");
  if (!contactId) return;

  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  const [contact] = await db
    .select()
    .from(schema.contacts)
    .where(eq(schema.contacts.id, contactId))
    .limit(1);
  if (!contact) return;

  // Idempotent: one open deal per contact.
  const existing = await db
    .select({ id: schema.deals.id })
    .from(schema.deals)
    .where(
      and(
        eq(schema.deals.organizationId, org.id),
        eq(schema.deals.contactId, contactId),
      ),
    )
    .limit(1);
  if (existing.length > 0) return;

  // Notes look like: "Owns GULFSTREAM G550 · S/N 5137 · N100HB"
  const aircraft = contact.notes?.replace(/^Owns\s+/, "") ?? null;

  await db.insert(schema.deals).values({
    organizationId: org.id,
    title: contact.name,
    aircraft,
    stage: "lead",
    contactId,
  });

  revalidatePath("/pipeline");
  revalidatePath("/");
}

/** Move a deal to another stage. */
export async function moveDeal(formData: FormData) {
  const dealId = String(formData.get("dealId") ?? "");
  const stage = String(formData.get("stage") ?? "");
  if (!dealId || !STAGES.includes(stage as (typeof STAGES)[number])) return;

  await db
    .update(schema.deals)
    .set({ stage, updatedAt: new Date() })
    .where(eq(schema.deals.id, dealId));

  revalidatePath("/pipeline");
}

/** Set the estimated deal value. */
export async function setDealValue(formData: FormData) {
  const dealId = String(formData.get("dealId") ?? "");
  const raw = String(formData.get("valueUsd") ?? "").replace(/[^0-9]/g, "");
  if (!dealId) return;

  await db
    .update(schema.deals)
    .set({ valueUsd: raw ? Number(raw) : null, updatedAt: new Date() })
    .where(eq(schema.deals.id, dealId));

  revalidatePath("/pipeline");
}
