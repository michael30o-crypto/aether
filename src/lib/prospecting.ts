import { desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { computeSignals } from "@/lib/flight-sync";
import { dueSteps, type DueStep } from "@/lib/sequences";

// ============================================================
// MODULE 05 — Prospecting queue.
// "Who do I call today, and why?" — computed live, never stored.
// Rank order:
//   1. Follow-ups due (a promise to a human beats any signal)
//   2. Sequence steps due (planned touches — Module 09)
//   3. GONE QUIET watched aircraft (strongest sell-side signal)
//   4. SLOWING watched aircraft
//   5. Contacts never called (first touch)
// Contacts whose last outcome is "not-interested" are excluded
// unless a follow-up was explicitly scheduled.
// ============================================================

export type QueueRow = {
  contactId: string | null; // null → not promoted to a contact yet
  nNumber: string | null;
  name: string;
  aircraft: string | null;
  location: string | null;
  reason: string;
  priority: "FOLLOW-UP" | "SEQUENCE" | "GONE QUIET" | "SLOWING" | "FIRST TOUCH";
  lastCall: { outcome: string; note: string | null; at: Date } | null;
  seq: DueStep | null; // set for SEQUENCE rows — carries kind + draft text
};

const PRIORITY_ORDER: QueueRow["priority"][] = [
  "FOLLOW-UP",
  "SEQUENCE",
  "GONE QUIET",
  "SLOWING",
  "FIRST TOUCH",
];

export async function buildCallQueue(orgId: string): Promise<QueueRow[]> {
  const [contacts, signals, seqDue] = await Promise.all([
    db
      .select()
      .from(schema.contacts)
      .where(eq(schema.contacts.organizationId, orgId)),
    computeSignals(orgId),
    dueSteps(orgId),
  ]);

  // Latest call per contact (small N — org contacts only).
  const contactIds = contacts.map((c) => c.id);
  const calls =
    contactIds.length > 0
      ? await db
          .select()
          .from(schema.callLogs)
          .where(inArray(schema.callLogs.contactId, contactIds))
          .orderBy(desc(schema.callLogs.createdAt))
      : [];
  const lastCall = new Map<string, (typeof calls)[number]>();
  for (const c of calls) if (!lastCall.has(c.contactId)) lastCall.set(c.contactId, c);

  const byNNumber = new Map(
    contacts.filter((c) => c.registryNNumber).map((c) => [c.registryNNumber!, c]),
  );

  const rows: QueueRow[] = [];
  const queued = new Set<string>(); // contact ids already in the queue

  const fmtLast = (c: (typeof calls)[number] | undefined) =>
    c ? { outcome: c.outcome, note: c.note, at: c.createdAt } : null;

  const locationOf = (c: (typeof contacts)[number]) =>
    [c.city, c.state].filter(Boolean).join(", ") || null;

  // 1. Follow-ups due.
  const now = Date.now();
  for (const c of contacts) {
    const last = lastCall.get(c.id);
    if (!last?.followUpAt || last.followUpAt.getTime() > now) continue;
    const overdueDays = Math.floor((now - last.followUpAt.getTime()) / 86400000);
    rows.push({
      contactId: c.id,
      nNumber: c.registryNNumber,
      name: c.name,
      aircraft: c.notes?.replace(/^Owns\s+/, "") ?? null,
      location: locationOf(c),
      reason:
        overdueDays > 0
          ? `follow-up ${overdueDays}d overdue (promised ${last.followUpAt.toISOString().slice(0, 10)})`
          : "follow-up due today",
      priority: "FOLLOW-UP",
      lastCall: fmtLast(last),
      seq: null,
    });
    queued.add(c.id);
  }

  // 2. Sequence steps due (skip contacts already queued via follow-up —
  // an explicit promise outranks a scheduled touch).
  for (const s of seqDue) {
    if (queued.has(s.contactId)) continue;
    const contact = contacts.find((c) => c.id === s.contactId);
    rows.push({
      contactId: s.contactId,
      nNumber: s.nNumber,
      name: s.contactName,
      aircraft: s.aircraft,
      location: contact ? locationOf(contact) : null,
      reason: `${s.sequenceName} — step ${s.stepNo}/${s.totalSteps} (${s.kind})${
        s.daysOverdue > 0 ? ` · ${s.daysOverdue}d overdue` : ""
      }`,
      priority: "SEQUENCE",
      lastCall: fmtLast(lastCall.get(s.contactId)),
      seq: s,
    });
    queued.add(s.contactId);
  }

  // 2/3. Quiet watched aircraft → their owner (contact if promoted).
  for (const s of signals) {
    if (s.signal !== "GONE QUIET" && s.signal !== "SLOWING") continue;
    const contact = byNNumber.get(s.nNumber);
    if (contact) {
      if (queued.has(contact.id)) continue;
      const last = lastCall.get(contact.id);
      if (last?.outcome === "not-interested" && !last.followUpAt) continue;
      rows.push({
        contactId: contact.id,
        nNumber: s.nNumber,
        name: contact.name,
        aircraft: s.label ? `${s.label} · N${s.nNumber}` : `N${s.nNumber}`,
        location: locationOf(contact),
        reason: `${s.label ?? `N${s.nNumber}`} quiet for ${s.daysQuiet}d (${s.activity30d} flights in 30d)`,
        priority: s.signal,
        lastCall: fmtLast(last),
        seq: null,
      });
      queued.add(contact.id);
    } else {
      // Watched + quiet but owner never promoted — surface with the FAA owner
      // name so one click makes them a contact.
      const [reg] = await db
        .select({ registrantName: schema.faaRegistrations.registrantName })
        .from(schema.faaRegistrations)
        .where(eq(schema.faaRegistrations.nNumber, s.nNumber))
        .limit(1);
      rows.push({
        contactId: null,
        nNumber: s.nNumber,
        name: reg?.registrantName ?? `Owner of N${s.nNumber}`,
        aircraft: s.label ? `${s.label} · N${s.nNumber}` : `N${s.nNumber}`,
        location: null,
        reason: `${s.label ?? `N${s.nNumber}`} quiet for ${s.daysQuiet}d — owner not in contacts yet`,
        priority: s.signal,
        lastCall: null,
        seq: null,
      });
    }
  }

  // 4. First touch — verified contacts never called.
  for (const c of contacts) {
    if (queued.has(c.id) || lastCall.has(c.id)) continue;
    rows.push({
      contactId: c.id,
      nNumber: c.registryNNumber,
      name: c.name,
      aircraft: c.notes?.replace(/^Owns\s+/, "") ?? null,
      location: locationOf(c),
      reason: `never contacted${c.verifiedSource ? ` · verified via ${c.verifiedSource}` : ""}`,
      priority: "FIRST TOUCH",
      lastCall: null,
      seq: null,
    });
    queued.add(c.id);
  }

  rows.sort(
    (a, b) =>
      PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority),
  );
  return rows;
}

/** Calls made today + follow-ups scheduled — the header stat line. */
export async function prospectStats(orgId: string) {
  const [row] = await db
    .select({
      callsToday: sql<number>`count(*) filter (where ${schema.callLogs.createdAt} > date_trunc('day', now()))::int`,
      followUpsSet: sql<number>`count(*) filter (where ${schema.callLogs.followUpAt} is not null and ${schema.callLogs.followUpAt} > now())::int`,
      connectedTotal: sql<number>`count(*) filter (where ${schema.callLogs.outcome} = 'connected')::int`,
    })
    .from(schema.callLogs)
    .where(eq(schema.callLogs.organizationId, orgId));
  return row;
}

/** Last calls logged — so contacts never silently vanish from the page. */
export async function recentCalls(orgId: string, limit = 15) {
  return db
    .select({
      id: schema.callLogs.id,
      outcome: schema.callLogs.outcome,
      note: schema.callLogs.note,
      followUpAt: schema.callLogs.followUpAt,
      createdAt: schema.callLogs.createdAt,
      contactName: schema.contacts.name,
    })
    .from(schema.callLogs)
    .innerJoin(schema.contacts, eq(schema.callLogs.contactId, schema.contacts.id))
    .where(eq(schema.callLogs.organizationId, orgId))
    .orderBy(desc(schema.callLogs.createdAt))
    .limit(limit);
}
