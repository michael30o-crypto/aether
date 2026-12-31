"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { parsePrice } from "@/lib/money";
import { makeLinkToken } from "@/lib/public-links";
import { z } from "zod";
import { NEXT_STATUS } from "./status";

function readAskingPrice(data: FormData) {
  const raw = String(data.get("askingUsd") ?? "").trim();
  const askingUsd = parsePrice(raw);
  if (raw && !askingUsd) return { error: "Enter a positive price in USD, such as $4.5M." };
  const source = String(data.get("askSource") ?? "").trim();
  const date = String(data.get("askConfirmedAt") ?? "").trim();
  if (!source && !date) return { price: { askingUsd, askSource: null, askConfirmedAt: null } };
  if (!askingUsd || !source || source.length > 250 || !z.iso.date().safeParse(date).success ||
      date > new Date().toISOString().slice(0, 10))
    return { error: "For a confirmed ask, enter the price, a seller reference and a confirmation date no later than today." };
  return { price: { askingUsd, askSource: source, askConfirmedAt: new Date(date) } };
}

function refresh(nNumber: string) {
  revalidatePath(`/registry/N${nNumber}`);
  revalidatePath("/market");
  revalidatePath("/clients");
  revalidatePath("/prospect");
  revalidatePath("/");
}

/** List an aircraft for sale (or open an acquisition mandate). */
export async function createListing(formData: FormData) {
  const raw = String(formData.get("tail") ?? "").trim().toUpperCase();
  const nNumber = raw.replace(/^N/, "");
  const { org } = await requireSession();
  if (!nNumber || nNumber.length > 6) return { error: "Enter a US registration." };

  const [reg] = await db
    .select({ nNumber: schema.faaRegistrations.nNumber })
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, nNumber))
    .limit(1);
  if (!reg) return { error: "Tail not found in the US registry. Check the number." };

  const kind = formData.get("kind") === "acquisition" ? "acquisition" : "sale";
  const result = readAskingPrice(formData);
  if (!result.price) return { error: result.error };
  if (kind !== "sale" && result.price.askConfirmedAt) return { error: "Only sale listings can have confirmed asking prices." };
  const notes = String(formData.get("notes") ?? "").trim() || null;
  if (notes && notes.length > 2000) return { error: "Keep your notes under 2,000 characters." };

  const [created] = await db.insert(schema.listings).values({
    organizationId: org.id,
    nNumber,
    kind,
    ...result.price,
    notes,
  }).onConflictDoNothing().returning({ id: schema.listings.id });

  if (!created) return { error: "This aircraft already has an active listing." };
  refresh(nNumber);
  return { ok: `N${nNumber} listed.` };
}

export async function updateAskingPrice(formData: FormData) {
  const { org } = await requireSession();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { error: "Select an active sale listing." };
  const result = readAskingPrice(formData);
  if (!result.price) return { error: result.error };
  const l = schema.listings;
  const [updated] = await db.update(l).set({ ...result.price, updatedAt: new Date() })
    .where(and(eq(l.id, id.data), eq(l.organizationId, org.id), eq(l.kind, "sale"), eq(l.status, "active")))
    .returning({ nNumber: l.nNumber });
  if (!updated) return { error: "That sale listing is no longer active." };
  refresh(updated.nNumber);
  return { ok: result.price.askConfirmedAt ? "Seller confirmation recorded." : "Listing updated without confirmation." };
}

/** Move a listing through the deal: active → under-contract → sold, or off-market. */
export async function setListingStatus(formData: FormData) {
  const { org } = await requireSession();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  const previous = String(formData.get("previous") ?? "");
  if (!z.uuid().safeParse(id).success || !Object.hasOwn(NEXT_STATUS, previous) || !NEXT_STATUS[previous].includes(status))
    return { error: "Choose an available status." };

  const l = schema.listings;
  const [updated] = await db.update(l).set({ status, updatedAt: new Date(), askConfirmedAt: null, askSource: null })
    .where(and(eq(l.id, id), eq(l.organizationId, org.id), eq(l.status, previous)))
    .returning({ nNumber: l.nNumber })
    .catch((error: unknown) => {
      if (error instanceof Error && error.cause instanceof Error && "code" in error.cause && error.cause.code === "23505")
        return [];
      throw error;
    });
  if (!updated) return { error: "The listing changed or another listing is active. Refresh before retrying." };

  refresh(updated.nNumber);
  return { ok: "Listing updated." };
}

/** One-click client link from a listing — carries the asking price over. */
export async function createListingShareLink(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { org } = await requireSession();
  if (!z.uuid().safeParse(id).success) return { error: "Choose a listing." };
  const [listing] = await db
    .select()
    .from(schema.listings)
    .where(and(eq(schema.listings.id, id), eq(schema.listings.organizationId, org.id),
      eq(schema.listings.kind, "sale"), eq(schema.listings.status, "active")))
    .limit(1);
  if (!listing) return { error: "Choose an active sale listing to share an asking price." };

  const token = makeLinkToken();

  await db.insert(schema.shareLinks).values({
    organizationId: listing.organizationId,
    token,
    nNumber: listing.nNumber,
    askingUsd: listing.askingUsd,
  });

  revalidatePath("/market");
  revalidatePath(`/registry/N${listing.nNumber}`);
  return { ok: `Report created. Open N${listing.nNumber} to copy the link.` };
}
