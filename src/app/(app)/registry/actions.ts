"use server";

import { and, eq, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { dataMode } from "@/lib/data-mode";
import { identifyModel } from "@/lib/aircraft-models";
import { internationalRecords, worldKey } from "@/lib/international";
import { isInternationalKey } from "@/lib/registries";
import { makeLinkToken } from "@/lib/public-links";
import { parsePrice } from "@/lib/money";
import { z } from "zod";

/** Copy the registrant and record where the contact came from. */
export async function addToContacts(formData: FormData) {
  const { org } = await requireSession();
  const nNumber = String(formData.get("nNumber") ?? "");
  if (!nNumber) return { error: "Choose an aircraft." };

  const [reg] = await db
    .select()
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg?.registrantName) return { error: "This registration has no named owner." };

  const [ref] = await db
    .select()
    .from(schema.faaAircraftRef)
    .where(eq(schema.faaAircraftRef.code, reg.mfrMdlCode))
    .limit(1);

  const name = reg.registrantName;
  const created = await db.transaction(async (tx) => {
    await tx.select({ id: schema.organizations.id }).from(schema.organizations)
      .where(eq(schema.organizations.id, org.id)).for("update");
    const [existing] = await tx.select({ id: schema.contacts.id }).from(schema.contacts)
      .where(and(eq(schema.contacts.organizationId, org.id), eq(schema.contacts.registryNNumber, nNumber)))
      .limit(1);
    if (existing) return false;
    await tx.insert(schema.contacts).values({
      organizationId: org.id, name, kind: "owner", verifiedSource: dataMode() === "sample" ? "Sample registry" : "FAA registry",
      registryNNumber: reg.nNumber, street: reg.street, city: reg.city, state: reg.state, country: reg.country,
      notes: `Registered to ${name}: ${ref ? `${ref.make} ${identifyModel(ref.make, ref.model, reg.serialNumber).name} · ` : ""}S/N ${reg.serialNumber} · N${reg.nNumber}`,
    });
    return true;
  });

  revalidatePath("/contacts");
  revalidatePath(`/registry/N${nNumber}`);
  revalidatePath("/prospect");
  revalidatePath("/");
  return { ok: created ? "Owner added to Contacts." : "Already in Contacts." };
}

/** Put an airframe on the flight-activity watchlist (Module 02). */
export async function addToWatch(formData: FormData) {
  const { org } = await requireSession();
  const nNumber = String(formData.get("nNumber") ?? "");
  if (!nNumber) return { error: "Choose an aircraft." };

  const [reg] = await db
    .select()
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg?.modeSCodeHex) return { error: "No transponder code on file." };

  const [ref] = await db
    .select()
    .from(schema.faaAircraftRef)
    .where(eq(schema.faaAircraftRef.code, reg.mfrMdlCode))
    .limit(1);

  const type = identifyModel(ref?.make, ref?.model, reg.serialNumber);
  const [added] = await db.insert(schema.aircraftWatch).values({
    organizationId: org.id,
    nNumber,
    icao24: reg.modeSCodeHex.trim().toLowerCase(),
    label: ref
      ? `${ref.make} ${type.name}${type.serialRule ? " (verify variant)" : ""} · S/N ${reg.serialNumber}`
      : `S/N ${reg.serialNumber}`,
  }).onConflictDoNothing().returning({ id: schema.aircraftWatch.id });

  revalidatePath("/");
  revalidatePath(`/registry/N${nNumber}`);
  revalidatePath("/prospect");
  return { ok: added ? `Watching N${nNumber}.` : "Already on your watchlist." };
}

/** A national registration may have no public Mode S code. */
export async function addWorldToWatch(formData: FormData) {
  const { org } = await requireSession();
  const key = String(formData.get("aircraftKey") ?? formData.get("icao24") ?? "").trim();
  if (!isInternationalKey(key)) return { error: "Choose an international aircraft." };

  const [ac] = await db
    .select()
    .from(schema.worldAircraft)
    .where(and(internationalRecords(), or(eq(worldKey, key), eq(schema.worldAircraft.registration, key))))
    .limit(1);
  if (!ac) return { error: "Aircraft no longer in the imported registers." };

  const type = identifyModel(ac.manufacturer, ac.model || ac.typecode, ac.serialNumber);
  const [added] = await db.insert(schema.aircraftWatch).values({
    organizationId: org.id,
    // Foreign registrations (G-EGVA, VP-CML…) start with a letter; FAA
    // N-number suffixes always start with a digit. UI uses that to render.
    nNumber: ac.registration ?? key,
    icao24: ac.icao24,
    label: [ac.manufacturer, type.name, type.serialRule && "(verify variant)", ac.country && `· ${ac.country}`]
      .filter(Boolean)
      .join(" "),
  }).onConflictDoNothing().returning({ id: schema.aircraftWatch.id });

  revalidatePath("/prospect");
  revalidatePath("/");
  return { ok: added ? "Aircraft added to watchlist." : "Already on your watchlist." };
}

export async function removeWatch(formData: FormData) {
  const { org } = await requireSession();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { error: "Choose an aircraft." };
  const watch = schema.aircraftWatch;
  const [removed] = await db.delete(watch).where(and(eq(watch.id, id.data), eq(watch.organizationId, org.id)))
    .returning({ tail: watch.nNumber });
  if (!removed) return { error: "This aircraft is not on your watchlist." };
  revalidatePath("/prospect");
  revalidatePath("/");
  if (/^\d/.test(removed.tail)) revalidatePath(`/registry/N${removed.tail}`);
  return { ok: "Removed from watchlist." };
}

/** MODULE 10 — package an aircraft into a branded client report link. */
export async function createShareLink(formData: FormData) {
  const { org } = await requireSession();
  const nNumber = String(formData.get("nNumber") ?? "").trim().toUpperCase();
  if (!nNumber) return { error: "Choose an aircraft." };

  const [reg] = await db
    .select({ nNumber: schema.faaRegistrations.nNumber })
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg) return { error: "Registration unavailable." };

  const note = String(formData.get("note") ?? "").trim() || null;
  const askingRaw = String(formData.get("askingUsd") ?? "").trim();
  const askingUsd = parsePrice(askingRaw);
  if (askingRaw && !askingUsd) return { error: "Enter a valid asking price." };
  if (note && note.length > 2000) return { error: "Keep your note under 2,000 characters." };

  // URL-safe token — unguessable, no auth needed on the public page.
  const token = makeLinkToken();

  await db.insert(schema.shareLinks).values({
    organizationId: org.id,
    token,
    nNumber,
    note,
    askingUsd,
  });

  revalidatePath(`/registry/N${nNumber}`);
  revalidatePath("/market");
  return { ok: "Report ready. Copy the client link above." };
}

/** Disable a client report link (the page 404s afterward). */
export async function revokeShareLink(formData: FormData) {
  const { org } = await requireSession();
  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success) return { error: "Choose a link." };
  const [removed] = await db
    .update(schema.shareLinks)
    .set({ revoked: 1 })
    .where(
      and(eq(schema.shareLinks.id, id), eq(schema.shareLinks.organizationId, org.id), eq(schema.shareLinks.revoked, 0)),
    ).returning({ tail: schema.shareLinks.nNumber });

  if (!removed) return { error: "This link is no longer available." };
  revalidatePath(`/registry/N${removed.tail}`);
  revalidatePath("/market");
  return { ok: "Link revoked." };
}
