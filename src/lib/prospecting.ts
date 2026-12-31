import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { computeSignals, type AircraftSignal } from "@/lib/flight-sync";
import { dueSteps, type DueStep } from "@/lib/sequences";
import { describeSignal, observationDate } from "./signals";
import { observationSource } from "./data-mode";

// ============================================================
// MODULE 05 — Prospecting queue.
// "Who do I call today, and why?" — computed live, never stored.
// Rank order:
//   1. Follow-ups due (a promise to a human beats any signal)
//   2. Sequence steps due (planned touches — Module 09)
//   3. GONE QUIET watched aircraft (check coverage first)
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
  label: string;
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

export async function buildDailyBrief(orgId: string, watched?: Promise<AircraftSignal[]>) {
  const [contacts, signals, seqDue] = await Promise.all([
    db
      .select()
      .from(schema.contacts)
      .where(eq(schema.contacts.organizationId, orgId)),
    watched ?? computeSignals(orgId),
    dueSteps(orgId),
  ]);

  const calls = await db.selectDistinctOn([schema.callLogs.contactId]).from(schema.callLogs)
    .where(eq(schema.callLogs.organizationId, orgId))
    .orderBy(schema.callLogs.contactId, desc(schema.callLogs.createdAt), desc(schema.callLogs.id));
  const lastCall = new Map(calls.map(c => [c.contactId, c]));
  const byId = new Map(contacts.map(c => [c.id, c]));

  const byNNumber = new Map(
    contacts.filter((c) => c.registryNNumber).map((c) => [c.registryNNumber!, c]),
  );

  const rows: QueueRow[] = [];
  const upcoming: { contactId: string; name: string; at: Date }[] = [];
  const queued = new Set<string>(); // contact ids already in the queue

  const fmtLast = (c: (typeof calls)[number] | undefined) =>
    c ? { outcome: c.outcome, note: c.note, at: c.createdAt } : null;

  const locationOf = (c: (typeof contacts)[number]) =>
    [c.city, c.state].filter(Boolean).join(", ") || null;

  // 1. Follow-ups due.
  const now = Date.now();
  for (const c of contacts) {
    const last = lastCall.get(c.id);
    if (!last?.followUpAt) continue;
    if (last.followUpAt.getTime() > now) {
      upcoming.push({ contactId: c.id, name: c.name, at: last.followUpAt });
      queued.add(c.id);
      continue;
    }
    const overdueDays = Math.floor((now - last.followUpAt.getTime()) / 86400000);
    rows.push({
      contactId: c.id,
      nNumber: c.registryNNumber,
      name: c.name,
      aircraft: c.registryNNumber ? `N${c.registryNNumber}` : null,
      location: locationOf(c),
      reason:
        overdueDays > 0
          ? `follow-up ${overdueDays}d overdue (promised ${last.followUpAt.toISOString().slice(0, 10)})`
          : "follow-up due today",
      priority: "FOLLOW-UP",
      label: "Follow-up",
      lastCall: fmtLast(last),
      seq: null,
    });
    queued.add(c.id);
  }

  // 2. Sequence steps due (skip contacts already queued via follow-up —
  // an explicit promise outranks a scheduled touch).
  for (const s of seqDue) {
    if (queued.has(s.contactId) || lastCall.get(s.contactId)?.outcome === "not-interested") continue;
    const contact = byId.get(s.contactId);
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
      label: "Outreach",
      lastCall: fmtLast(lastCall.get(s.contactId)),
      seq: s,
    });
    queued.add(s.contactId);
  }

  // 2/3. Quiet watched aircraft → their owner (contact if promoted).
  for (const s of signals) {
    if (s.signal !== "GONE QUIET" && s.signal !== "SLOWING") continue;
    if (!s.usRegistration) continue;
    const status = describeSignal(s);
    const evidence = `${observationSource()} · ${observationDate(s.lastSeen)} · ${status.confidence} confidence`;
    const contact = byNNumber.get(s.nNumber);
    if (contact) {
      if (queued.has(contact.id)) continue;
      const last = lastCall.get(contact.id);
      if (last && (last.outcome === "not-interested" || last.followUpAt || (s.lastSeen && last.createdAt >= s.lastSeen))) continue;
      rows.push({
        contactId: contact.id,
        nNumber: s.nNumber,
        name: contact.name,
        aircraft: s.label ? `${s.label} · N${s.nNumber}` : `N${s.nNumber}`,
        location: locationOf(contact),
        reason: `${evidence}. ${status.action}`,
        label: "Check gap",
        priority: s.signal,
        lastCall: fmtLast(last),
        seq: null,
      });
      queued.add(contact.id);
    } else {
      // Watched + quiet but owner never promoted — surface with the FAA owner
      // name so one click makes them a contact.
      if (!s.owner) continue;
      rows.push({
        contactId: null,
        nNumber: s.nNumber,
        name: s.owner,
        aircraft: s.label ? `${s.label} · N${s.nNumber}` : `N${s.nNumber}`,
        location: null,
        reason: `${evidence}. Check the registration before outreach.`,
        label: "Check gap",
        priority: s.signal,
        lastCall: null,
        seq: null,
      });
    }
  }

  // First touch — contacts without a logged call.
  for (const c of contacts) {
    if (queued.has(c.id) || lastCall.has(c.id)) continue;
    rows.push({
      contactId: c.id,
      nNumber: c.registryNNumber,
      name: c.name,
      aircraft: c.registryNNumber ? `N${c.registryNNumber}` : null,
      location: locationOf(c),
      reason: `No calls logged${c.verifiedSource ? ` · Source: ${c.verifiedSource}` : ""}`,
      priority: "FIRST TOUCH",
      label: "First touch",
      lastCall: null,
      seq: null,
    });
    queued.add(c.id);
  }

  rows.sort(
    (a, b) => PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority)
      || (lastCall.get(a.contactId ?? "")?.followUpAt?.getTime() ?? 0)
        - (lastCall.get(b.contactId ?? "")?.followUpAt?.getTime() ?? 0),
  );
  return { queue: rows, upcoming: upcoming.sort((a, b) => a.at.getTime() - b.at.getTime()) };
}

/** Calls made today and connections across all calls. */
export async function prospectStats(orgId: string) {
  const [row] = await db
    .select({
      callsToday: sql<number>`count(*) filter (where ${schema.callLogs.createdAt} > date_trunc('day', now()))::int`,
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
    .where(and(eq(schema.callLogs.organizationId, orgId), eq(schema.contacts.organizationId, orgId)))
    .orderBy(desc(schema.callLogs.createdAt))
    .limit(limit);
}
