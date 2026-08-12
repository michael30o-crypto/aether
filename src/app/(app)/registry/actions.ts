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

/** Put an airframe on the flight-activity watchlist (Module 02). */
export async function addToWatch(formData: FormData) {
  const nNumber = String(formData.get("nNumber") ?? "");
  if (!nNumber) return;

  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  const [reg] = await db
    .select()
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg?.modeSCodeHex) return; // no Mode S hex → not trackable via ADS-B

  const existing = await db
    .select({ id: schema.aircraftWatch.id })
    .from(schema.aircraftWatch)
    .where(
      and(
        eq(schema.aircraftWatch.organizationId, org.id),
        eq(schema.aircraftWatch.nNumber, nNumber),
      ),
    )
    .limit(1);
  if (existing.length > 0) return;

  const [ref] = await db
    .select()
    .from(schema.faaAircraftRef)
    .where(eq(schema.faaAircraftRef.code, reg.mfrMdlCode))
    .limit(1);

  await db.insert(schema.aircraftWatch).values({
    organizationId: org.id,
    nNumber,
    icao24: reg.modeSCodeHex.trim().toLowerCase(),
    label: ref
      ? `${ref.make} ${ref.model} · S/N ${reg.serialNumber}`
      : `S/N ${reg.serialNumber}`,
  });

  revalidatePath("/signals");
}

/** Watch a non-US airframe from the worldwide registry (keyed by icao24). */
export async function addWorldToWatch(formData: FormData) {
  const icao24 = String(formData.get("icao24") ?? "").trim().toLowerCase();
  if (!icao24) return;

  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  const [ac] = await db
    .select()
    .from(schema.worldAircraft)
    .where(eq(schema.worldAircraft.icao24, icao24))
    .limit(1);
  if (!ac) return;

  const existing = await db
    .select({ id: schema.aircraftWatch.id })
    .from(schema.aircraftWatch)
    .where(
      and(
        eq(schema.aircraftWatch.organizationId, org.id),
        eq(schema.aircraftWatch.icao24, icao24),
      ),
    )
    .limit(1);
  if (existing.length > 0) return;

  await db.insert(schema.aircraftWatch).values({
    organizationId: org.id,
    // Foreign registrations (G-EGVA, VP-CML…) start with a letter; FAA
    // N-number suffixes always start with a digit. UI uses that to render.
    nNumber: ac.registration ?? icao24,
    icao24,
    label: [ac.manufacturer, ac.model, ac.country && `· ${ac.country}`]
      .filter(Boolean)
      .join(" "),
  });

  revalidatePath("/signals");
}

/** MODULE 10 — package an aircraft into a branded client report link. */
export async function createShareLink(formData: FormData) {
  const nNumber = String(formData.get("nNumber") ?? "").trim().toUpperCase();
  if (!nNumber) return;

  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  const [reg] = await db
    .select({ nNumber: schema.faaRegistrations.nNumber })
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg) return;

  const note = String(formData.get("note") ?? "").trim() || null;
  const askingRaw = String(formData.get("askingUsd") ?? "").replace(/[^0-9]/g, "");
  const askingUsd = askingRaw ? Number(askingRaw) : null;

  // URL-safe token — unguessable, no auth needed on the public page.
  const token = crypto.randomUUID().replace(/-/g, "").slice(0, 20);

  await db.insert(schema.shareLinks).values({
    organizationId: org.id,
    token,
    nNumber,
    note,
    askingUsd,
  });

  revalidatePath(`/registry/N${nNumber}`);
}

/** Disable a client report link (the page 404s afterward). */
export async function revokeShareLink(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const nNumber = String(formData.get("nNumber") ?? "");
  if (!id) return;

  await db
    .update(schema.shareLinks)
    .set({ revoked: 1 })
    .where(eq(schema.shareLinks.id, id));

  if (nNumber) revalidatePath(`/registry/N${nNumber}`);
}
