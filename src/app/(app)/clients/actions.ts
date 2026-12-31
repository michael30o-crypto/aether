"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { dataMode } from "@/lib/data-mode";
import { nationalRegisters, regionCountries } from "@/lib/registries";
import { requireSession } from "@/lib/session";
import { parsePrice } from "@/lib/money";
import { resolveRoute } from "@/lib/mission";
import { z } from "zod";

function wholeNumber(input: FormDataEntryValue | null) {
  const raw = String(input ?? "").trim();
  if (!raw) return null;
  return /^\d+$/.test(raw) ? Number(raw) : NaN;
}

const criteria = z.object({
  scope: z.enum(["us", "world"]),
  priceBasis: z.enum(["any", "listed", "confirmed"]),
  minRangeNm: z.int32().positive().nullable(),
  minPassengers: z.int32().positive().nullable(),
  maxAgeYears: z.int32().nonnegative().max(new Date().getUTCFullYear() - 1903).nullable(),
});

export async function saveClient(formData: FormData) {
  const { org } = await requireSession();
  const id = String(formData.get("id") ?? "");
  if (id && !z.uuid().safeParse(id).success) return { error: "Choose a buyer." };
  const contactId = String(formData.get("contactId") ?? "");
  if (contactId) {
    if (!z.uuid().safeParse(contactId).success) return { error: "Choose a contact from this workspace." };
    const c = schema.contacts;
    const [contact] = await db.select({ id: c.id }).from(c)
      .where(and(eq(c.id, contactId), eq(c.organizationId, org.id)));
    if (!contact) return { error: "This contact is no longer available." };
  }
  const name = String(formData.get("name") ?? "").trim();
  const wantMake = String(formData.get("wantMake") ?? "").trim();
  const wantModel = String(formData.get("wantModel") ?? "").trim();
  if (!name) return { error: "Enter the buyer's name." };
  if (wantMake.length > 100 || wantModel.length > 100 || /[%_\\]/.test(wantMake + wantModel))
    return { error: "Use a make or model without wildcards, up to 100 characters." };

  const budgetRaw = String(formData.get("budgetUsd") ?? "").trim();
  const budgetUsd = parsePrice(budgetRaw);
  if (budgetRaw && !budgetUsd) return { error: "Enter a positive budget in USD, such as $18.5M." };
  const statePref = String(formData.get("statePref") ?? "").trim().toUpperCase();
  if (statePref && !/^[A-Z]{2}$/.test(statePref)) return { error: "Use a two-letter US state code." };
  const countryPref = String(formData.get("countryPref") ?? "").trim();
  if (countryPref.length > 100 || /[%_\\]/.test(countryPref)) return { error: "Enter a country name without wildcards." };
  const parsed = criteria.safeParse({
    scope: formData.get("scope") ?? "us",
    priceBasis: formData.get("priceBasis") ?? "any",
    minRangeNm: wholeNumber(formData.get("minRangeNm")),
    minPassengers: wholeNumber(formData.get("minPassengers")),
    maxAgeYears: wholeNumber(formData.get("maxAgeYears")),
  });
  if (!parsed.success) return { error: "Check coverage and price filters. Use positive whole numbers for range and passengers, and zero or more for age." };
  const { scope, priceBasis, minRangeNm, minPassengers } = parsed.data;
  if (scope === "world" && (statePref || priceBasis !== "any")) return { error: "US states and listing prices are only available for US searches." };
  if (scope === "us" && countryPref) return { error: "Clear the country or choose international coverage." };
  if (countryPref && dataMode() === "registry" && !regionCountries(countryPref).length &&
      !nationalRegisters.some((r) => r.country.toLowerCase() === countryPref.toLowerCase()))
    return { error: "Choose a country or region covered by the imported registers." };
  const route = await resolveRoute(
    String(formData.get("origin") ?? "").trim().toUpperCase(),
    String(formData.get("destination") ?? "").trim().toUpperCase(),
  );
  if ("error" in route) return { error: route.error };
  if (!wantMake && !wantModel && !minRangeNm && !minPassengers && !route.routeNm)
    return { error: "Enter a make, model, route, minimum range or passenger count." };
  const company = String(formData.get("company") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();

  if (name.length > 200 || company.length > 200 || notes.length > 2000)
    return { error: "Names can be up to 200 characters and notes up to 2,000." };
  const values = {
    ...parsed.data,
    ...route,
    name,
    contactId: contactId || null,
    company: company || null,
    wantMake: wantMake || null,
    wantModel: wantModel || null,
    statePref: statePref || null,
    countryPref: countryPref || null,
    budgetUsd,
    notes: notes || null,
  };
  const c = schema.clients;
  const [saved] = id
    ? await db.update(c).set(values).where(and(eq(c.id, id), eq(c.organizationId, org.id))).returning({ id: c.id })
    : await db.insert(c).values({ organizationId: org.id, ...values }).returning({ id: c.id });
  if (!saved) return { error: "This mandate no longer exists." };

  revalidatePath("/clients");
  revalidatePath("/contacts");
  revalidatePath("/");
  return { ok: "Buyer mandate saved.", href: `/clients?buyer=${saved.id}#mandate` };
}

export async function toggleClientStatus(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { org } = await requireSession();
  if (!z.uuid().safeParse(id).success) return { error: "Choose a buyer." };
  const [client] = await db
    .select()
    .from(schema.clients)
    .where(and(eq(schema.clients.id, id), eq(schema.clients.organizationId, org.id)))
    .limit(1);
  if (!client) return { error: "This buyer is no longer available." };
  const [updated] = await db
    .update(schema.clients)
    .set({ status: client.status === "active" ? "paused" : "active" })
    .where(and(eq(schema.clients.id, id), eq(schema.clients.organizationId, org.id), eq(schema.clients.status, client.status)))
    .returning({ status: schema.clients.status });
  if (!updated) return { error: "This mandate changed. Refresh and try again." };
  revalidatePath("/clients");
  revalidatePath("/");
  return { ok: updated.status === "active" ? "Matching resumed." : "Matching paused." };
}

export async function deleteClient(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { org } = await requireSession();
  if (!z.uuid().safeParse(id).success) return { error: "Choose a buyer." };
  const [deleted] = await db
    .delete(schema.clients)
    .where(and(eq(schema.clients.id, id), eq(schema.clients.organizationId, org.id)))
    .returning({ id: schema.clients.id });
  if (!deleted) return { error: "This mandate is no longer available." };
  revalidatePath("/clients");
  revalidatePath("/contacts");
  revalidatePath("/");
  return { ok: "Mandate removed." };
}
