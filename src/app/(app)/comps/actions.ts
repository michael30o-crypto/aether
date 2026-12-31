"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/session";
import { parsePrice } from "@/lib/money";
import { isFixtureSource } from "@/lib/valuation";
import { z } from "zod";

function parseDate(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return new Date();
  if (!z.iso.date().safeParse(s) || s > new Date().toISOString().slice(0, 10)) return null;
  return new Date(s);
}

export async function addComp(formData: FormData) {
  const { org } = await requireSession();

  const make = String(formData.get("make") ?? "").trim().toUpperCase();
  const model = String(formData.get("model") ?? "").trim().toUpperCase();
  const priceUsd = parsePrice(String(formData.get("priceUsd") ?? ""));
  if (!make || !model || !priceUsd) return { error: "Enter the make, model and a positive price." };

  const yearRaw = String(formData.get("yearMfr") ?? "").trim();
  const yearMfr = yearRaw ? Number(yearRaw) : null;
  if (yearRaw && (!/^\d{4}$/.test(yearRaw) || Number(yearRaw) <= 1900 || Number(yearRaw) >= 2100))
    return { error: "Enter a valid four-digit year." };
  const priceType = formData.get("priceType") === "sold" ? "sold" : "asking";
  const source = String(formData.get("source") ?? "manual").trim() || "manual";
  if (isFixtureSource(source)) return { error: "Use a real asking price or sale, not a sample." };
  const sourceRef = String(formData.get("sourceRef") ?? "").trim() || null;
  const observedAt = parseDate(String(formData.get("observedAt") ?? ""));
  if (!observedAt) return { error: "Choose a valid observation date no later than today." };

  await db.insert(schema.marketComps).values({
    organizationId: org.id,
    make: make.slice(0, 100),
    model: model.slice(0, 100),
    yearMfr,
    priceUsd,
    priceType,
    source: source.slice(0, 50),
    sourceRef,
    observedAt,
  });

  revalidatePath("/market");
  revalidatePath("/clients");
  revalidatePath("/");
  return { ok: "Comparable saved." };
}

/**
 * Bulk import — one comp per line:
 *   MAKE, MODEL, YEAR, PRICE, sold|asking, YYYY-MM-DD[, source[, ref]]
 * Price accepts 12500000, 12,500,000, $12.5M, 950K.
 * Lines that don't parse are reported back, never silently dropped.
 */
export async function importComps(
  _prev: { imported: number; errors: string[] },
  formData: FormData,
): Promise<{ imported: number; errors: string[] }> {
  const { org } = await requireSession();

  const text = String(formData.get("lines") ?? "");
  const defaultSource = String(formData.get("source") ?? "manual").trim() || "manual";
  const errors: string[] = [];
  const rows: (typeof schema.marketComps.$inferInsert)[] = [];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  if (!lines.length || lines.length > 1000) return { imported: 0, errors: ["Paste 1 to 1,000 observations at a time."] };

  for (const [i, line] of lines.entries()) {
    const parts = line.split(line.includes("\t") ? "\t" : ",").map((p) => p.trim());
    // Keep grouped USD prices intact even in a comma-delimited paste.
    while (parts[4] && /^\d{3}"?$/.test(parts[4])) parts[3] += "," + parts.splice(4, 1)[0];
    if (parts.length > 8) parts[7] = parts.splice(7).join(",");
    if (parts.length < 4) {
      errors.push(`Line ${i + 1}: need at least MAKE, MODEL, YEAR, PRICE — got "${line.slice(0, 60)}"`);
      continue;
    }
    const [make, model, yearRaw, priceRaw, typeRaw, dateRaw, sourceRaw, refRaw] = parts;
    const priceUsd = parsePrice(priceRaw.replace(/^"(.*)"$/, "$1"));
    if (!make || !model || !priceUsd) {
      errors.push(`Line ${i + 1}: unparseable price "${priceRaw}"`);
      continue;
    }
    const year = Number(yearRaw);
    const observedAt = parseDate(dateRaw ?? "");
    if ((yearRaw && (!/^\d{4}$/.test(yearRaw) || year <= 1900 || year >= 2100)) ||
        !observedAt || (typeRaw && !/^(asking|sold)$/i.test(typeRaw))) {
      errors.push(`Line ${i + 1}: check the year, price type and date.`);
      continue;
    }
    const source = sourceRaw || defaultSource;
    if (isFixtureSource(source)) {
      errors.push(`Line ${i + 1}: sample prices cannot be imported.`);
      continue;
    }
    rows.push({
      organizationId: org.id,
      make: make.toUpperCase().slice(0, 100),
      model: model.toUpperCase().slice(0, 100),
      yearMfr: year > 1900 && year < 2100 ? year : null,
      priceUsd,
      priceType: (typeRaw ?? "").toLowerCase() === "sold" ? "sold" : "asking",
      source: source.slice(0, 50),
      sourceRef: refRaw || null,
      observedAt,
    });
  }

  if (rows.length > 0) await db.insert(schema.marketComps).values(rows);

  revalidatePath("/market");
  revalidatePath("/clients");
  revalidatePath("/");
  return { imported: rows.length, errors };
}

export async function deleteComp(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { org } = await requireSession();
  if (!z.uuid().safeParse(id).success) return { error: "Select a comparable." };
  const [removed] = await db
    .delete(schema.marketComps)
    .where(
      and(eq(schema.marketComps.id, id), eq(schema.marketComps.organizationId, org.id)),
    ).returning({ id: schema.marketComps.id });
  if (!removed) return { error: "Record unavailable." };
  revalidatePath("/market");
  revalidatePath("/clients");
  revalidatePath("/");
  return { ok: "Comparable removed." };
}
