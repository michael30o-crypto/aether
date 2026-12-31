import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { dataMode } from "./data-mode";
import { parsePrice } from "./money";
import { identifyModel } from "./aircraft-models";

export type Verdict = "match" | "mismatch" | "flag" | "info" | "unverifiable";

export type Finding = {
  label: string;
  doc: string | null; // what the document claims
  registry: string | null; // what the primary source says
  verdict: Verdict;
  detail: string;
};

export type DocReport = {
  ok: boolean;
  error?: string;
  subject?: string; // N-number without prefix
  aircraftTitle?: string;
  findings: Finding[];
  otherTails: string[];
  chars: number;
};

const fmtDate = (d: string | null | undefined) =>
  d && d.length === 8 && d !== "00000000"
    ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`
    : null;

/** All plausible US registrations mentioned, most-mentioned first. */
function findTails(up: string): string[] {
  const counts = new Map<string, number>();
  for (const m of up.matchAll(/\bN(\d{1,5}[A-Z]{0,2})\b/g)) {
    const body = m[1];
    if (body.length > 5 || !/^\d/.test(body)) continue;
    counts.set(body, (counts.get(body) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

const tokens = (s: string) =>
  s.toUpperCase().split(/[^A-Z0-9]+/).filter((t) => t.length >= 3);

export async function verifyDocument(text: string, organizationId: string): Promise<DocReport> {
  const chars = text.length;
  if (chars < 20)
    return { ok: false, error: "No readable text found in the document.", findings: [], otherTails: [], chars };

  const up = text.toUpperCase().replace(/\s+/g, " ");
  const tails = findTails(up);
  if (tails.length === 0)
    return {
      ok: false,
      error:
        "No US tail number (N-number) found in the document, so there is nothing to verify it against.",
      findings: [],
      otherTails: [],
      chars,
    };

  const subject = tails[0];
  const otherTails = tails.slice(1, 6).map((t) => `N${t}`);
  const findings: Finding[] = [];

  const [reg] = await db
    .select()
    .from(schema.faaRegistrations)
    .where(eq(schema.faaRegistrations.nNumber, subject))
    .limit(1);

  // ---- Registration existence / cancellation ------------------
  if (!reg) {
    const [gone] = await db
      .select()
      .from(schema.faaDereg)
      .where(eq(schema.faaDereg.nNumber, subject))
      .orderBy(desc(schema.faaDereg.cancelDate))
      .limit(1);
    findings.push(
      gone
        ? {
            label: "Registration",
            doc: `N${subject}`,
            registry: `cancelled ${fmtDate(gone.cancelDate) ?? "(date unknown)"}`,
            verdict: "flag",
            detail: `A cancellation record exists for N${subject}. Check the current registration and serial number before relying on this document.`,
          }
        : {
            label: "Registration",
            doc: `N${subject}`,
            registry: "not found",
            verdict: "flag",
            detail: `N${subject} was not found in the imported records. Check the tail number and the latest registry update.`,
          },
    );
    return { ok: true, subject, findings, otherTails, chars };
  }

  const [ref] = await db
    .select()
    .from(schema.faaAircraftRef)
    .where(eq(schema.faaAircraftRef.code, reg.mfrMdlCode))
    .limit(1);

  const type = identifyModel(ref?.make, ref?.model, reg.serialNumber);
  const aircraftTitle =
    [reg.yearMfr, ref?.make, type.name].filter(Boolean).join(" ") ||
    `N${subject}`;

  findings.push({
    label: "Registration",
    doc: `N${subject}`,
    registry: dataMode() === "sample" ? "sample registry" : "imported FAA registry",
    verdict: "match",
    detail: `N${subject} is listed as ${aircraftTitle}, serial ${reg.serialNumber || "not recorded"}.`,
  });

  // ---- Registration expiry ------------------------------------
  const expiry = fmtDate(reg.expirationDate);
  if (expiry) {
    const expired = expiry < new Date().toISOString().slice(0, 10);
    findings.push({
      label: "Registration expiry",
      doc: null,
      registry: expiry,
      verdict: expired ? "flag" : "info",
      detail: expired
        ? `The recorded expiration date (${expiry}) has passed. Check for a renewal.`
        : `The recorded expiration date is ${expiry}.`,
    });
  }

  // ---- Serial number -------------------------------------------
  const serialClaim =
    up.match(/(?:S\/N|S\.N\.|SN|SERIAL(?:\s*(?:NO|NUMBER|#))?)[:.#\s]+([A-Z0-9-]{2,15})\b/)?.[1] ??
    null;
  const norm = (s: string) => s.replace(/[^A-Z0-9]/g, "");
  if (!reg.serialNumber) {
    findings.push({ label: "Serial number", doc: serialClaim, registry: null, verdict: "unverifiable",
      detail: "No serial number is available in this registry record." });
  } else if (serialClaim) {
    const same = norm(serialClaim) === norm(reg.serialNumber.toUpperCase());
    findings.push({
      label: "Serial number",
      doc: serialClaim,
      registry: reg.serialNumber,
      verdict: same ? "match" : "mismatch",
      detail: same
        ? "The serial number matches the registration."
        : `The document says ${serialClaim}; the registration says ${reg.serialNumber}. Confirm which aircraft the document describes.`,
    });
  } else {
    findings.push({
      label: "Serial number",
      doc: null,
      registry: reg.serialNumber,
      verdict: "unverifiable",
      detail: `No serial number was detected. Ask the seller to confirm ${reg.serialNumber}.`,
    });
  }

  // ---- Year of manufacture -------------------------------------
  // Labeled ("YEAR: 2014") or positional ("2014 GULFSTREAM G550").
  const refToks = ref ? [...new Set([...tokens(ref.make), ...tokens(ref.model)])] : [];
  const yearClaim =
    up.match(/(?:YEAR(?:\s*OF\s*(?:MFR|MANUFACTURE))?|YOM|MODEL\s*YEAR|MANUFACTURED)[:.\s]+((?:19|20)\d{2})\b/)?.[1] ??
    [...up.matchAll(/\b((?:19|20)\d{2})\s+([A-Z0-9-]+)/g)].find((m) =>
      refToks.some((t) => m[2].includes(t)),
    )?.[1] ??
    null;
  if (reg.yearMfr) {
    if (yearClaim) {
      const same = Number(yearClaim) === reg.yearMfr;
      findings.push({
        label: "Year of manufacture",
        doc: yearClaim,
        registry: String(reg.yearMfr),
        verdict: same ? "match" : "mismatch",
        detail: same
          ? "The stated year matches the registry."
          : `The document says ${yearClaim}; the registry says ${reg.yearMfr}. Check whether the document uses the delivery year.`,
      });
    } else {
      findings.push({
        label: "Year of manufacture",
        doc: null,
        registry: String(reg.yearMfr),
        verdict: "unverifiable",
        detail: `No year of manufacture was identified. The registry lists ${reg.yearMfr}.`,
      });
    }
  }

  // ---- Make / model --------------------------------------------
  if (ref) {
    const words = new Set(up.split(/[^A-Z0-9]+/));
    const hit = refToks.filter(t => words.has(t));
    const model = (type.name ?? ref.model).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    const matches = model.length > 0 && model.every(t => words.has(t));
    findings.push({
      label: "Make & model",
      doc: matches ? type.name : hit.join(", ") || null,
      registry: `${ref.make} ${ref.model}`,
      verdict: type.serialRule ? "flag" : matches ? "match" : "unverifiable",
      detail: type.serialRule ? `${type.name}: ${type.serialRule.reason}` : matches
        ? "The registered model appears in the document."
        : "The registered model was not identified. Check the exact model and variant.",
    });
  }

  // ---- Registered owner ----------------------------------------
  if (reg.registrantName) {
    const ownerToks = tokens(reg.registrantName).filter(
      (t) => !["LLC", "INC", "CORP", "TRUST", "COMPANY", "TRUSTEE"].includes(t),
    );
    const named = ownerToks.some((t) => up.includes(t));
    findings.push({
      label: "Registered owner",
      doc: named ? "named in document" : "not named in document",
      registry: reg.registrantName,
      verdict: "info",
      detail: named
        ? `The registered owner (${reg.registrantName}) is referenced in the document.`
        : "The registered name was not identified. Confirm the seller’s authority separately.",
    });
  }

  const priorCount = reg.serialNumber ? await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.faaDereg)
    .where(
      and(
        eq(schema.faaDereg.serialNumber, reg.serialNumber),
        eq(schema.faaDereg.mfrMdlCode, reg.mfrMdlCode),
      ),
    )
    .then((r) => r[0]?.n ?? 0) : 0;
  findings.push({
    label: "Prior US registrations",
    doc: null,
    registry:
      priorCount === 0
        ? "no matching records"
        : `${priorCount} prior registration${priorCount === 1 ? "" : "s"}`,
    verdict: "info",
    detail:
      priorCount === 0
        ? "No cancellations matched the serial number and model code in this dataset. This does not establish clear title."
        : "The cancellation file contains matching records. Request a title search before closing.",
  });

  // ---- Hours claims vs observed radar --------------------------
  const hoursClaim =
    up.match(/([\d,]{3,7}(?:\.\d)?)\s*(?:HOURS|HRS)\s*(?:TOTAL|TT|TTAF)?/)?.[1] ??
    up.match(/(?:TTAF|TOTAL\s*TIME|AFTT)[:.\s]+([\d,]{3,7}(?:\.\d)?)/)?.[1] ??
    null;
  const icao = reg.modeSCodeHex?.trim().toLowerCase() || null;
  const radar = hoursClaim && icao && dataMode() !== "registry"
    ? await db
        .select({
          sessions: sql<number>`count(*)::int`,
          last: sql<string | null>`to_char(max(${schema.flightActivity.lastSeen}), 'YYYY-MM-DD')`,
        })
        .from(schema.flightActivity)
        .where(eq(schema.flightActivity.icao24, icao))
        .then((r) => r[0])
    : null;
  if (hoursClaim) {
    findings.push({
      label: "Airframe hours",
      doc: `${hoursClaim} hours`,
      registry: radar?.sessions
        ? `${radar.sessions} observed sessions${radar.last ? `, last ${radar.last}` : ""}`
        : "no observations available",
      verdict: "unverifiable",
      detail: "Check total time against the logbooks. Observed sessions do not measure flight hours.",
    });
  }

  // ---- Asking price vs your own listing ------------------------
  const amounts = [...up.matchAll(/(?:(ASK(?:ING)?(?: PRICE)?|LIST PRICE|PRICE)\s*[:=-]?\s*)?\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)(?:\s*(MILLION|MM|M|K)\b)?(?!\d|[,.]\d)/g)];
  const asks = amounts.filter(m => m[1]);
  const prices = new Set((asks.length ? asks : amounts).map(m => parsePrice(m[2] + (m[3] === "K" ? "K" : m[3] ? "M" : ""))));
  const priceClaim = prices.size === 1 ? [...prices][0] : null;
  if (prices.size > 1) findings.push({
    label: "Asking price", doc: "multiple amounts", registry: null, verdict: "unverifiable",
    detail: "More than one price appears in the document. Confirm the asking price before comparing.",
  });
  if (priceClaim) {
    const [mine] = await db
      .select({ asking: schema.listings.askingUsd, status: schema.listings.status })
      .from(schema.listings)
      .where(
        and(
          eq(schema.listings.organizationId, organizationId),
          eq(schema.listings.nNumber, subject),
          eq(schema.listings.kind, "sale"),
          eq(schema.listings.status, "active"),
        ),
      )
      .limit(1);
    if (mine?.asking != null) {
      const same = mine.asking === priceClaim;
      findings.push({
        label: "Asking price",
        doc: `$${priceClaim.toLocaleString()}`,
        registry: `your listing: $${mine.asking.toLocaleString()}`,
        verdict: same ? "match" : "flag",
        detail: same
          ? "The price in the document matches your live listing."
          : `The document and your active listing for N${subject} have different prices. Confirm the current ask before sharing.`,
      });
    } else {
      findings.push({
        label: "Asking price",
        doc: `$${priceClaim.toLocaleString()}`,
        registry: null,
        verdict: "info",
        detail: "Price stated in the document. You have no live listing for this tail to compare it against.",
      });
    }
  }

  // ---- Airworthiness -------------------------------------------
  const aw = fmtDate(reg.airworthinessDate);
  if (aw)
    findings.push({
      label: "Airworthiness",
      doc: null,
      registry: `certificate dated ${aw}`,
      verdict: "info",
      detail: `FAA airworthiness certificate on file since ${aw}.`,
    });

  return { ok: true, subject, aircraftTitle, findings, otherTails, chars };
}
