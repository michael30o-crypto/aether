"use server";

import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import {
  advanceEnrollment,
  enrollContact,
  stopEnrollment,
} from "@/lib/sequences";

export async function enroll(formData: FormData) {
  const sequenceId = String(formData.get("sequenceId") ?? "");
  const contactId = String(formData.get("contactId") ?? "");
  if (!sequenceId || !contactId) return;
  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) return;
  await enrollContact(org.id, sequenceId, contactId);
  revalidatePath("/sequences");
  revalidatePath("/prospect");
  revalidatePath("/");
}

export async function advanceStep(formData: FormData) {
  const enrollmentId = String(formData.get("enrollmentId") ?? "");
  if (!enrollmentId) return;
  await advanceEnrollment(enrollmentId);
  revalidatePath("/sequences");
  revalidatePath("/prospect");
  revalidatePath("/");
}

export async function stopSequence(formData: FormData) {
  const enrollmentId = String(formData.get("enrollmentId") ?? "");
  if (!enrollmentId) return;
  await stopEnrollment(enrollmentId);
  revalidatePath("/sequences");
  revalidatePath("/prospect");
  revalidatePath("/");
}
