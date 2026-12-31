"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { STAGES } from "./stages";
import { z } from "zod";
import { parsePrice } from "@/lib/money";

/** Open a deal from a contact. Aircraft pulled from the contact's notes. */
export async function createDeal(formData: FormData) {
  const contactId = String(formData.get("contactId") ?? "");
  const { org } = await requireSession();
  if (!z.uuid().safeParse(contactId).success) return { error: "Choose a contact." };

  const [contact] = await db
    .select()
    .from(schema.contacts)
    .where(
      and(
        eq(schema.contacts.id, contactId),
        eq(schema.contacts.organizationId, org.id),
      ),
    )
    .limit(1);
  if (!contact) return { error: "Contact unavailable." };
  const aircraft = contact.registryNNumber ? `N${contact.registryNNumber}` : null;

  const [created] = await db.insert(schema.deals).values({
    organizationId: org.id,
    title: contact.name,
    aircraft,
    stage: "lead",
    contactId,
  }).onConflictDoNothing().returning({ id: schema.deals.id });
  if (!created) return { error: "This contact already has a deal in the pipeline." };

  revalidatePath("/pipeline");
  revalidatePath("/contacts");
  revalidatePath("/");
  return { ok: "Deal opened in Lead." };
}

/** Move a deal to another stage. */
export async function moveDeal(formData: FormData) {
  const dealId = String(formData.get("dealId") ?? "");
  const { org } = await requireSession();
  const stage = z.enum(STAGES).safeParse(formData.get("stage"));
  if (!z.uuid().safeParse(dealId).success || !stage.success) return { error: "Choose a valid deal stage." };
  const [moved] = await db
    .update(schema.deals)
    .set({ stage: stage.data, updatedAt: new Date() })
    .where(and(eq(schema.deals.id, dealId), eq(schema.deals.organizationId, org.id)))
    .returning({ id: schema.deals.id });

  if (!moved) return { error: "Deal unavailable." };
  revalidatePath("/pipeline");
  revalidatePath("/");
  return { ok: `Moved to ${stage.data}.` };
}

/** Set the estimated deal value. */
export async function setDealValue(formData: FormData) {
  const dealId = String(formData.get("dealId") ?? "");
  const { org } = await requireSession();
  const raw = String(formData.get("valueUsd") ?? "").trim();
  const valueUsd = parsePrice(raw);
  if (!z.uuid().safeParse(dealId).success) return { error: "Choose a deal." };
  if (raw && !valueUsd) return { error: "Enter a positive USD amount or leave blank." };
  const [saved] = await db
    .update(schema.deals)
    .set({ valueUsd, updatedAt: new Date() })
    .where(and(eq(schema.deals.id, dealId), eq(schema.deals.organizationId, org.id)))
    .returning({ id: schema.deals.id });

  if (!saved) return { error: "Deal unavailable." };
  revalidatePath("/pipeline");
  revalidatePath("/");
  return { ok: "Deal value updated." };
}
