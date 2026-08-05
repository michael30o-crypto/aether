"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";

/** Promote an FAA registration's owner to a verified org contact. */
export async function addToContacts(formData: FormData) {
  const nNumber = String(formData.get("nNumber") ?? "");
  if (!nNumber) return;

  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  const [reg] = await db
    .select()
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg || !reg.registrantName) return;

  // Idempotent: skip if this registration is already a contact for this org.
  const existing = await db
    .select({ id: schema.contacts.id })
    .from(schema.contacts)
    .where(
      and(
        eq(schema.contacts.organizationId, org.id),
        eq(schema.contacts.registryNNumber, nNumber),
      ),
    )
    .limit(1);
  if (existing.length > 0) return;

  const [ref] = await db
    .select()
    .from(schema.faaAircraftRef)
    .where(eq(schema.faaAircraftRef.code, reg.mfrMdlCode))
    .limit(1);

  await db.insert(schema.contacts).values({
    organizationId: org.id,
    name: reg.registrantName,
    kind: "owner",
    verifiedSource: "FAA registry",
    registryNNumber: reg.nNumber,
    street: reg.street,
    city: reg.city,
    state: reg.state,
    country: reg.country,
    notes: ref
      ? `Owns ${ref.make} ${ref.model} · S/N ${reg.serialNumber} · N${reg.nNumber}`
      : `Owns S/N ${reg.serialNumber} · N${reg.nNumber}`,
  });

  revalidatePath("/contacts");
  revalidatePath("/");
}
