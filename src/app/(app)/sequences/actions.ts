"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/session";
import { z } from "zod";
import {
  advanceEnrollment,
  enrollContact,
  stopEnrollment,
} from "@/lib/sequences";

function refresh() {
  revalidatePath("/sequences");
  revalidatePath("/prospect");
  revalidatePath("/");
}

export async function enroll(formData: FormData) {
  const { org } = await requireSession();
  const sequenceId = String(formData.get("sequenceId") ?? "");
  const contactId = String(formData.get("contactId") ?? "");
  if (!z.uuid().safeParse(sequenceId).success || !z.uuid().safeParse(contactId).success)
    return { error: "Choose a contact and playbook." };
  const result = await enrollContact(org.id, sequenceId, contactId);
  if (result === "invalid") return { error: "This contact or playbook is unavailable." };
  if (result === "already") return { error: "Already enrolled in this playbook." };
  refresh();
  return { ok: "Enrolled. Due steps appear in Daily brief." };
}

export async function advanceStep(formData: FormData) {
  const { org } = await requireSession();
  const enrollmentId = String(formData.get("enrollmentId") ?? "");
  const step = Number(formData.get("stepNo"));
  if (!z.uuid().safeParse(enrollmentId).success || !Number.isInteger(step) || step < 1 ||
      !(await advanceEnrollment(org.id, enrollmentId, step)))
    return { error: "This step is no longer due. Refresh your queue." };
  refresh();
  return { ok: "Step completed." };
}

export async function stopSequence(formData: FormData) {
  const { org } = await requireSession();
  const enrollmentId = String(formData.get("enrollmentId") ?? "");
  if (!z.uuid().safeParse(enrollmentId).success || !(await stopEnrollment(org.id, enrollmentId)))
    return { error: "This enrollment is no longer active." };
  refresh();
  return { ok: "Outreach stopped." };
}
