"use server";

import { redirect } from "next/navigation";
import { TransactionRollbackError } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, normalizeEmail, safeEqual, signupMode } from "@/lib/auth";
import { takeSlot } from "@/lib/limits";
import { addStarterPlays } from "@/lib/playbooks";
import { createSession } from "@/lib/session";

export type SignupState = {
  error: string | null;
  entered?: { orgName: string; name: string; email: string };
};

export async function signup(
  _prev: SignupState,
  formData: FormData,
): Promise<SignupState> {
  const orgName = String(formData.get("orgName") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const rawEmail = String(formData.get("email") ?? "");
  const email = normalizeEmail(rawEmail);
  const password = String(formData.get("password") ?? "");
  const invalid = (error: string): SignupState => ({
    error,
    entered: { orgName: orgName.slice(0, 120), name: name.slice(0, 120), email: rawEmail.slice(0, 254) },
  });

  const mode = signupMode();
  if (mode === "closed") return { error: "Registration is closed. Ask your brokerage for access." };
  if (!orgName || !name || orgName.length > 120 || name.length > 120)
    return invalid("Enter your name and brokerage (up to 120 characters each).");
  if (!email) return invalid("Enter a valid email address.");
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH)
    return invalid(`Choose a password with ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
  if (!(await takeSlot("signup", "all", 30, 60)))
    return invalid("Too many requests. Please try again in a minute.");
  if (mode === "invite" && !safeEqual(String(formData.get("code") ?? ""), process.env.AETHER_SIGNUP_CODE ?? ""))
    return invalid("Check your invitation code and try again.");

  const passwordHash = await hashPassword(password);
  const user = await db.transaction(async (tx) => {
    const [org] = await tx.insert(schema.organizations).values({ name: orgName }).returning();
    const [created] = await tx.insert(schema.users)
      .values({ organizationId: org.id, email, name, role: "owner", passwordHash })
      .onConflictDoNothing({ target: schema.users.email })
      .returning({ id: schema.users.id });
    if (!created) tx.rollback();
    await addStarterPlays(tx, org.id);
    return created;
  }).catch((error: unknown) => {
    if (error instanceof TransactionRollbackError) return null;
    throw error;
  });

  if (!user) return invalid("Could not create the workspace with that email. Try signing in.");
  await createSession(user.id);
  redirect("/");
}
