"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";

export async function addClient(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const wantMake = String(formData.get("wantMake") ?? "").trim();
  const wantModel = String(formData.get("wantModel") ?? "").trim();
  // A client with no aircraft criteria can't be matched — reject silently
  // (the form marks the fields, this is the server-side backstop).
  if (!name || (!wantMake && !wantModel)) return;

  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  const budgetRaw = String(formData.get("budgetUsd") ?? "").replace(/[^0-9]/g, "");
  const budgetUsd = budgetRaw ? Number(budgetRaw) : null;
  const statePref = String(formData.get("statePref") ?? "").trim().toUpperCase();
  const company = String(formData.get("company") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();

  await db.insert(schema.clients).values({
    organizationId: org.id,
    name: name.slice(0, 200),
    company: company ? company.slice(0, 200) : null,
    wantMake: wantMake || null,
    wantModel: wantModel || null,
    statePref: /^[A-Z]{2}$/.test(statePref) ? statePref : null,
    budgetUsd: budgetUsd && Number.isSafeInteger(budgetUsd) ? budgetUsd : null,
    notes: notes ? notes.slice(0, 2000) : null,
  });

  revalidatePath("/clients");
  revalidatePath("/");
}

export async function toggleClientStatus(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const [client] = await db
    .select()
    .from(schema.clients)
    .where(eq(schema.clients.id, id))
    .limit(1);
  if (!client) return;
  await db
    .update(schema.clients)
    .set({ status: client.status === "active" ? "paused" : "active" })
    .where(eq(schema.clients.id, id));
  revalidatePath("/clients");
  revalidatePath("/");
}

export async function deleteClient(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await db.delete(schema.clients).where(eq(schema.clients.id, id));
  revalidatePath("/clients");
  revalidatePath("/");
}
