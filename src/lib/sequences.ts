import { and, asc, desc, eq, inArray, lte } from "drizzle-orm";
import { db, schema } from "@/db";

// ============================================================
// MODULE 09 — Outreach sequences.
// A sequence is a multi-touch playbook (call → email → letter …).
// Enrolling a contact schedules step 1; completing a step schedules
// the next one N days out. Due steps surface in the prospecting
// queue so the day still starts on ONE page.
// ============================================================

export function renderTemplate(
  tpl: string | null,
  vars: { name: string; aircraft: string | null; company: string | null },
): string {
  if (!tpl) return "";
  return tpl
    .replaceAll("{name}", vars.name)
    .replaceAll("{aircraft}", vars.aircraft ?? "your aircraft")
    .replaceAll("{company}", vars.company ?? "your company");
}

export type DueStep = {
  enrollmentId: string;
  contactId: string;
  contactName: string;
  nNumber: string | null;
  aircraft: string | null;
  sequenceName: string;
  stepNo: number;
  totalSteps: number;
  kind: string; // call | email | letter
  rendered: string;
  daysOverdue: number;
};

/** Steps due now for active enrollments, oldest-due first. */
export async function dueSteps(orgId: string): Promise<DueStep[]> {
  const now = new Date();
  const rows = await db
    .select({
      enrollmentId: schema.sequenceEnrollments.id,
      contactId: schema.sequenceEnrollments.contactId,
      currentStep: schema.sequenceEnrollments.currentStep,
      nextDueAt: schema.sequenceEnrollments.nextDueAt,
      sequenceId: schema.sequenceEnrollments.sequenceId,
      sequenceName: schema.sequences.name,
      contactName: schema.contacts.name,
      nNumber: schema.contacts.registryNNumber,
      notes: schema.contacts.notes,
    })
    .from(schema.sequenceEnrollments)
    .innerJoin(
      schema.sequences,
      eq(schema.sequences.id, schema.sequenceEnrollments.sequenceId),
    )
    .innerJoin(
      schema.contacts,
      eq(schema.contacts.id, schema.sequenceEnrollments.contactId),
    )
    .where(
      and(
        eq(schema.sequenceEnrollments.organizationId, orgId),
        eq(schema.sequenceEnrollments.status, "active"),
        lte(schema.sequenceEnrollments.nextDueAt, now),
      ),
    )
    .orderBy(asc(schema.sequenceEnrollments.nextDueAt));

  if (rows.length === 0) return [];

  const seqIds = [...new Set(rows.map((r) => r.sequenceId))];
  const steps = await db
    .select()
    .from(schema.sequenceSteps)
    .where(inArray(schema.sequenceSteps.sequenceId, seqIds));
  const bySeq = new Map<string, typeof steps>();
  for (const s of steps) {
    const list = bySeq.get(s.sequenceId) ?? [];
    list.push(s);
    bySeq.set(s.sequenceId, list);
  }

  const out: DueStep[] = [];
  for (const r of rows) {
    const seqSteps = (bySeq.get(r.sequenceId) ?? []).sort((a, b) => a.stepNo - b.stepNo);
    const step = seqSteps.find((s) => s.stepNo === r.currentStep);
    if (!step) continue; // step deleted — enrollment is stale, skip safely
    const aircraft = r.notes?.replace(/^Owns\s+/, "") ?? null;
    out.push({
      enrollmentId: r.enrollmentId,
      contactId: r.contactId,
      contactName: r.contactName,
      nNumber: r.nNumber,
      aircraft,
      sequenceName: r.sequenceName,
      stepNo: r.currentStep,
      totalSteps: seqSteps.length,
      kind: step.kind,
      rendered: renderTemplate(step.template, {
        name: r.contactName,
        aircraft,
        company: null,
      }),
      daysOverdue: Math.max(
        0,
        Math.floor((now.getTime() - r.nextDueAt.getTime()) / 86400000),
      ),
    });
  }
  return out;
}

/** Enroll a contact — idempotent: one active enrollment per contact+sequence. */
export async function enrollContact(
  orgId: string,
  sequenceId: string,
  contactId: string,
): Promise<"enrolled" | "already" | "invalid"> {
  const [seq] = await db
    .select()
    .from(schema.sequences)
    .where(and(eq(schema.sequences.id, sequenceId), eq(schema.sequences.organizationId, orgId)))
    .limit(1);
  const [contact] = await db
    .select({ id: schema.contacts.id })
    .from(schema.contacts)
    .where(and(eq(schema.contacts.id, contactId), eq(schema.contacts.organizationId, orgId)))
    .limit(1);
  if (!seq || !contact) return "invalid";

  const existing = await db
    .select({ id: schema.sequenceEnrollments.id })
    .from(schema.sequenceEnrollments)
    .where(
      and(
        eq(schema.sequenceEnrollments.contactId, contactId),
        eq(schema.sequenceEnrollments.sequenceId, sequenceId),
        eq(schema.sequenceEnrollments.status, "active"),
      ),
    )
    .limit(1);
  if (existing.length > 0) return "already";

  const [firstStep] = await db
    .select()
    .from(schema.sequenceSteps)
    .where(eq(schema.sequenceSteps.sequenceId, sequenceId))
    .orderBy(asc(schema.sequenceSteps.stepNo))
    .limit(1);
  if (!firstStep) return "invalid"; // a sequence with no steps can't run

  await db.insert(schema.sequenceEnrollments).values({
    organizationId: orgId,
    sequenceId,
    contactId,
    currentStep: firstStep.stepNo,
    nextDueAt: new Date(Date.now() + firstStep.daysAfter * 86400000),
  });
  return "enrolled";
}

/** Complete the current step → schedule the next, or finish the sequence. */
export async function advanceEnrollment(enrollmentId: string): Promise<void> {
  const [enr] = await db
    .select()
    .from(schema.sequenceEnrollments)
    .where(eq(schema.sequenceEnrollments.id, enrollmentId))
    .limit(1);
  if (!enr || enr.status !== "active") return;

  const steps = await db
    .select()
    .from(schema.sequenceSteps)
    .where(eq(schema.sequenceSteps.sequenceId, enr.sequenceId))
    .orderBy(asc(schema.sequenceSteps.stepNo));
  const next = steps.find((s) => s.stepNo > enr.currentStep);

  await db
    .update(schema.sequenceEnrollments)
    .set(
      next
        ? {
            currentStep: next.stepNo,
            nextDueAt: new Date(Date.now() + next.daysAfter * 86400000),
            updatedAt: new Date(),
          }
        : { status: "done", updatedAt: new Date() },
    )
    .where(eq(schema.sequenceEnrollments.id, enrollmentId));
}

/** If the contact has an active enrollment whose DUE step is a call,
 *  logging a call completes that step automatically. */
export async function autoAdvanceCallStep(contactId: string): Promise<void> {
  const now = new Date();
  const enrollments = await db
    .select()
    .from(schema.sequenceEnrollments)
    .where(
      and(
        eq(schema.sequenceEnrollments.contactId, contactId),
        eq(schema.sequenceEnrollments.status, "active"),
        lte(schema.sequenceEnrollments.nextDueAt, now),
      ),
    );
  for (const enr of enrollments) {
    const [step] = await db
      .select()
      .from(schema.sequenceSteps)
      .where(
        and(
          eq(schema.sequenceSteps.sequenceId, enr.sequenceId),
          eq(schema.sequenceSteps.stepNo, enr.currentStep),
        ),
      )
      .limit(1);
    if (step?.kind === "call") await advanceEnrollment(enr.id);
  }
}

export async function stopEnrollment(enrollmentId: string): Promise<void> {
  await db
    .update(schema.sequenceEnrollments)
    .set({ status: "stopped", updatedAt: new Date() })
    .where(
      and(
        eq(schema.sequenceEnrollments.id, enrollmentId),
        eq(schema.sequenceEnrollments.status, "active"),
      ),
    );
}

/** Everything the /sequences page needs in one shot. */
export async function sequenceOverview(orgId: string) {
  const seqs = await db
    .select()
    .from(schema.sequences)
    .where(eq(schema.sequences.organizationId, orgId))
    .orderBy(asc(schema.sequences.createdAt));

  const steps =
    seqs.length > 0
      ? await db
          .select()
          .from(schema.sequenceSteps)
          .where(inArray(schema.sequenceSteps.sequenceId, seqs.map((s) => s.id)))
          .orderBy(asc(schema.sequenceSteps.stepNo))
      : [];

  const enrollments = await db
    .select({
      id: schema.sequenceEnrollments.id,
      sequenceId: schema.sequenceEnrollments.sequenceId,
      contactName: schema.contacts.name,
      currentStep: schema.sequenceEnrollments.currentStep,
      nextDueAt: schema.sequenceEnrollments.nextDueAt,
      status: schema.sequenceEnrollments.status,
      createdAt: schema.sequenceEnrollments.createdAt,
    })
    .from(schema.sequenceEnrollments)
    .innerJoin(
      schema.contacts,
      eq(schema.contacts.id, schema.sequenceEnrollments.contactId),
    )
    .where(eq(schema.sequenceEnrollments.organizationId, orgId))
    .orderBy(desc(schema.sequenceEnrollments.createdAt));

  return { seqs, steps, enrollments };
}
