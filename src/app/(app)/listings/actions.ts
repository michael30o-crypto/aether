"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";

/** List an aircraft for sale (or open an acquisition mandate). */
export async function createListing(formData: FormData) {
  const raw = String(formData.get("tail") ?? "").trim().toUpperCase();
  const nNumber = raw.replace(/^N/, "");
  if (!nNumber || nNumber.length > 6) return;

  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  const [reg] = await db
    .select({ nNumber: schema.faaRegistrations.nNumber })
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg) return; // not on the registry — nothing to auto-fill

  // One live listing per airframe per org.
  const existing = await db
    .select({ id: schema.listings.id })
    .from(schema.listings)
    .where(
      and(
        eq(schema.listings.organizationId, org.id),
        eq(schema.listings.nNumber, nNumber),
        eq(schema.listings.status, "active"),
      ),
    )
    .limit(1);
  if (existing.length > 0) return;

  const kind = formData.get("kind") === "acquisition" ? "acquisition" : "sale";
  const askingRaw = String(formData.get("askingUsd") ?? "").replace(/[^0-9]/g, "");
  const notes = String(formData.get("notes") ?? "").trim() || null;

  await db.insert(schema.listings).values({
    organizationId: org.id,
    nNumber,
    kind,
    askingUsd: askingRaw ? Number(askingRaw) : null,
    notes,
  });

  revalidatePath("/listings");
}

/** Move a listing through the deal: active → under-contract → sold, or off-market. */
export async function setListingStatus(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!id || !["active", "under-contract", "sold", "off-market"].includes(status))
    return;

  await db
    .update(schema.listings)
    .set({ status, updatedAt: new Date() })
    .where(eq(schema.listings.id, id));

  revalidatePath("/listings");
}

/** One-click client link from a listing — carries the asking price over. */
export async function createListingShareLink(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) return;

  const [listing] = await db
    .select()
    .from(schema.listings)
    .where(eq(schema.listings.id, id))
    .limit(1);
  if (!listing) return;

  const token = crypto.randomUUID().replace(/-/g, "").slice(0, 20);

  await db.insert(schema.shareLinks).values({
    organizationId: listing.organizationId,
    token,
    nNumber: listing.nNumber,
    askingUsd: listing.askingUsd,
  });

  revalidatePath("/listings");
  revalidatePath(`/registry/N${listing.nNumber}`);
}
