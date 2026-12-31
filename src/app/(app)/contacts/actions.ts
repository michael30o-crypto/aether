"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { normalizeEmail } from "@/lib/auth";

export async function saveContact(data: FormData) {
  const { org } = await requireSession();
  const field = (key: string) => String(data.get(key) ?? "").trim();
  const id = field("id");
  const name = field("name");
  const company = field("company");
  const phone = field("phone");
  const email = normalizeEmail(field("email"));
  const notes = field("notes");
  const kind = z.enum(["owner", "operator", "broker", "buyer"]).safeParse(data.get("kind"));
  if (!name || name.length > 200 || !kind.success) return { error: "Enter a name and contact type." };
  if (field("email") && !email) return { error: "Enter a valid email." };
  if (phone && !/^\+?[\d(). -]{5,32}$/.test(phone)) return { error: "Use a phone number with country code." };
  if (company.length > 200 || notes.length > 2000) return { error: "Use up to 200 characters for the company and 2,000 for notes." };
  const values = { name, kind: kind.data, company: company || null, phone: phone || null, email, notes: notes || null };
  let href: string | undefined;
  if (id) {
    if (!z.uuid().safeParse(id).success) return { error: "Select a contact." };
    const c = schema.contacts;
    const d = schema.deals;
    const updated = await db.transaction(async tx => {
      const scoped = and(eq(c.id, id), eq(c.organizationId, org.id));
      const [previous] = await tx.select({ name: c.name }).from(c).where(scoped).for("update");
      if (!previous) return false;
      await tx.update(c).set(values).where(scoped);
      if (name !== previous.name) {
        await tx.update(d).set({ title: name })
          .where(and(eq(d.organizationId, org.id), eq(d.contactId, id), eq(d.title, previous.name)));
      }
      return true;
    });
    if (!updated) return { error: "This contact is no longer available." };
  } else {
    const [created] = await db.insert(schema.contacts).values({ ...values, organizationId: org.id })
      .returning({ id: schema.contacts.id });
    href = `/contacts?person=${created.id}#person`;
  }
  revalidatePath("/contacts");
  revalidatePath("/prospect");
  revalidatePath("/pipeline");
  revalidatePath("/sequences");
  revalidatePath("/closing");
  revalidatePath("/");
  return { ok: id ? "Contact updated." : "Contact created.", href };
}
