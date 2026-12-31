"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, normalizeEmail, verifyPassword } from "@/lib/auth";
import { createSession, requireSession } from "@/lib/session";
import { takeSlot } from "@/lib/limits";

/** Owners/admins add teammates directly — no email invites in the pilot. */
export async function addTeammate(formData: FormData) {
  const session = await requireSession();
  if (!["owner", "admin"].includes(session.user.role))
    return { error: "Only owners and admins can add teammates." };

  const name = String(formData.get("name") ?? "").trim();
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  const role = formData.get("role") === "admin" ? "admin" : "member";

  if (!name || name.length > 120) return { error: "Enter a name up to 120 characters." };
  if (!email) return { error: "Enter a valid email address." };
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH)
    return { error: "Use a password between 12 and 256 characters." };
  if (role === "admin" && session.user.role !== "owner")
    return { error: "Only owners can add admins." };

  const [member] = await db.insert(schema.users).values({
    organizationId: session.org.id,
    email,
    name,
    role,
    passwordHash: await hashPassword(password),
  }).onConflictDoNothing({ target: schema.users.email }).returning({ id: schema.users.id });
  if (!member) return { error: "That email is unavailable." };

  revalidatePath("/team");
  return { ok: `${name} added to the team.` };
}

/** Remove a teammate (and their sessions via cascade). Can't remove yourself. */
export async function removeTeammate(formData: FormData) {
  const session = await requireSession();
  if (!["owner", "admin"].includes(session.user.role)) return { error: "Only managers can remove members." };

  const id = String(formData.get("id") ?? "");
  if (!z.uuid().safeParse(id).success || id === session.user.id) return { error: "Choose another member." };

  const [removed] = await db
    .delete(schema.users)
    .where(
      and(
        eq(schema.users.id, id),
        eq(schema.users.organizationId, session.org.id),
        session.user.role === "owner" ? ne(schema.users.role, "owner") : eq(schema.users.role, "member"),
      ),
    ).returning({ id: schema.users.id });
  if (!removed) return { error: "You cannot remove this account." };
  revalidatePath("/team");
  return { ok: "Member access removed." };
}

export async function changePassword(formData: FormData) {
  const { org, user } = await requireSession();
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("password") ?? "");
  if (!current || next.length < MIN_PASSWORD_LENGTH || next.length > MAX_PASSWORD_LENGTH || current === next)
    return { error: "Choose a new password between 12 and 256 characters." };
  if (!(await takeSlot("change-password", user.id, 8, 600))) return { error: "Try again in 10 minutes." };
  const u = schema.users;
  const self = and(eq(u.id, user.id), eq(u.organizationId, org.id));
  const [account] = await db.select({ hash: u.passwordHash }).from(u).where(self);
  if (!account || !await verifyPassword(current, account.hash)) return { error: "Check your current password." };
  const passwordHash = await hashPassword(next);
  const changed = await db.transaction(async (tx) => {
    const [updated] = await tx.update(u).set({ passwordHash })
      .where(and(self, eq(u.passwordHash, account.hash))).returning({ id: u.id });
    if (!updated) return false;
    await tx.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
    return true;
  });
  if (!changed) return { error: "This account changed. Sign in again." };
  await createSession(user.id);
  return { ok: "Password changed. Other sessions have been signed out." };
}
