// ============================================================
// MODULE 11 — Doc Check. Deterministic document verification.
//
// A spec sheet or listing document makes claims. Every claim that
// can be checked against a primary source gets checked: the FAA
// registry (tail, serial, year, make/model, owner, status), the
// deregistration file (title history, cancelled registrations),
// our own listings (asking price), and accumulated ADS-B radar
// (utilization context for hour claims).
//
// No AI, no API keys, no guessing: every verdict cites the
// registry row it came from. An LLM layer can sit on top later —
// this engine is what keeps it honest.
// ============================================================

import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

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

export async function verifyDocument(text: string): Promise<DocReport> {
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
            detail: `N${subject} is NOT an active US registration — the FAA cancelled it${gone.registrantName ? ` (last registrant: ${gone.registrantName})` : ""}. If this document is offering the aircraft under this tail number, ask why.`,
          }
        : {
            label: "Registration",
            doc: `N${subject}`,
            registry: "not found",
            verdict: "flag",
            detail: `N${subject} does not appear on the FAA registry at all — not active, not cancelled. The tail number may be mistyped in the document.`,
          },
    );
    return { ok: true, subject, findings, otherTails, chars };
  }

  const [ref] = await db
    .select()
    .from(schema.faaAircraftRef)
    .where(eq(schema.faaAircraftRef.code, reg.mfrMdlCode))
    .limit(1);

  const aircraftTitle =
    [reg.yearMfr, ref?.make, ref?.model].filter(Boolean).join(" ") ||
    `N${subject}`;

  findings.push({
    label: "Registration",
    doc: `N${subject}`,
    registry: "active on the FAA registry",
    verdict: "match",
    detail: `N${subject} is a live US registration: ${aircraftTitle}, serial ${reg.serialNumber}.`,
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
        ? `The FAA registration EXPIRED on ${expiry}. The aircraft cannot legally fly until renewed — worth raising before any deal.`
        : `Registration is current through ${expiry}.`,
    });
  }

  // ---- Serial number -------------------------------------------
  const serialClaim =
    up.match(/(?:S\/N|S\.N\.|SN|SERIAL(?:\s*(?:NO|NUMBER|#))?)[:.#\s]+([A-Z0-9-]{2,15})\b/)?.[1] ??
    null;
  const norm = (s: string) => s.replace(/[^A-Z0-9]/g, "");
  if (serialClaim) {
    const same = norm(serialClaim) === norm(reg.serialNumber.toUpperCase());
    findings.push({
      label: "Serial number",
      doc: serialClaim,
      registry: reg.serialNumber,
      verdict: same ? "match" : "mismatch",
      detail: same
        ? "The serial number in the document matches the FAA record for this tail."
        : `The document says serial ${serialClaim}, but the FAA has N${subject} as serial ${reg.serialNumber}. Either the document describes a DIFFERENT airframe, or a spec was copied from another aircraft. This must be resolved before anything else.`,
    });
  } else {
    findings.push({
      label: "Serial number",
      doc: null,
      registry: reg.serialNumber,
      verdict: "unverifiable",
      detail: `The document does not state a serial number. The FAA record for N${subject} is serial ${reg.serialNumber} — ask for it in writing; the serial, not the tail, identifies the airframe.`,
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
          ? "The stated year matches the FAA record."
          : `The document says ${yearClaim}; the FAA says ${reg.yearMfr}. A one-year gap is sometimes a delivery-vs-manufacture quibble — anything more is misrepresentation of age.`,
      });
    } else if (up.includes(String(reg.yearMfr))) {
      findings.push({
        label: "Year of manufacture",
        doc: String(reg.yearMfr),
        registry: String(reg.yearMfr),
        verdict: "match",
        detail: `The FAA year (${reg.yearMfr}) appears in the document.`,
      });
    } else {
      findings.push({
        label: "Year of manufacture",
        doc: null,
        registry: String(reg.yearMfr),
        verdict: "unverifiable",
        detail: `The document never states the year. FAA record: ${reg.yearMfr}.`,
      });
    }
  }

  // ---- Make / model --------------------------------------------
  if (ref) {
    const modelToks = [...new Set([...tokens(ref.make), ...tokens(ref.model)])];
    const hit = modelToks.filter((t) => up.includes(t));
    findings.push({
      label: "Make & model",
      doc: hit.length ? hit.join(", ") : null,
      registry: `${ref.make} ${ref.model}`,
      verdict: hit.length ? "match" : "mismatch",
      detail: hit.length
        ? `The document's type matches the FAA record (${ref.make} ${ref.model}).`
        : `Nothing in the document matches the FAA type for this tail (${ref.make} ${ref.model}). The document may describe a different aircraft than the tail number it quotes.`,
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
        : `The FAA registered owner is ${reg.registrantName}${reg.city ? ` of ${reg.city}, ${reg.state ?? ""}`.trimEnd() : ""} — the document never names them. Normal for broker sheets, but confirm the seller actually controls the title.`,
    });
  }

  // ---- Title history -------------------------------------------
  const priorCount = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.faaDereg)
    .where(
      and(
        eq(schema.faaDereg.serialNumber, reg.serialNumber),
        eq(schema.faaDereg.mfrMdlCode, reg.mfrMdlCode),
      ),
    )
    .then((r) => r[0]?.n ?? 0);
  findings.push({
    label: "US title history",
    doc: null,
    registry:
      priorCount === 0
        ? "no prior cancelled registrations"
        : `${priorCount} prior registration${priorCount === 1 ? "" : "s"}`,
    verdict: "info",
    detail:
      priorCount === 0
        ? "This airframe has never had a cancelled US registration — a clean, single-thread US history."
        : `This airframe appears ${priorCount} time${priorCount === 1 ? "" : "s"} in the FAA cancellation file — it has changed registration before. Ask for the full chain of title.`,
  });

  // ---- Hours claims vs observed radar --------------------------
  const hoursClaim =
    up.match(/([\d,]{3,7}(?:\.\d)?)\s*(?:HOURS|HRS)\s*(?:TOTAL|TT|TTAF)?/)?.[1] ??
    up.match(/(?:TTAF|TOTAL\s*TIME|AFTT)[:.\s]+([\d,]{3,7}(?:\.\d)?)/)?.[1] ??
    null;
  const icao = reg.modeSCodeHex?.trim().toLowerCase() || null;
  const radar = icao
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
        ? `${radar.sessions} flight sessions on our radar${radar.last ? `, last ${radar.last}` : ""}`
        : "no radar history yet",
      verdict: "unverifiable",
      detail: `Hour totals are self-reported — no public register confirms them. Only the logbooks can. Context: our live radar has observed ${radar?.sessions ?? 0} flight session${radar?.sessions === 1 ? "" : "s"} for this airframe${radar?.last ? ` (last seen ${radar.last})` : ""}. If the seller claims it "barely flies," the radar record is your cross-examination.`,
    });
  }

  // ---- Asking price vs your own listing ------------------------
  const priceClaim = [...up.matchAll(/\$\s?([\d,]{4,12})(?:\s?(?:USD|MM?|MILLION))?/g)]
    .map((m) => {
      let n = Number(m[1].replace(/,/g, ""));
      if (/MM?|MILLION/.test(m[0]) && n < 1000) n *= 1_000_000;
      return n;
    })
    .filter((n) => n >= 10_000)
    .sort((a, b) => b - a)[0];
  if (priceClaim) {
    const [mine] = await db
      .select({ asking: schema.listings.askingUsd, status: schema.listings.status })
      .from(schema.listings)
      .where(
        and(
          eq(schema.listings.nNumber, subject),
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
          : `The document says $${priceClaim.toLocaleString()}, but YOUR live listing for N${subject} says $${mine.asking.toLocaleString()}. One of them is stale — fix it before a client sees both.`,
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
