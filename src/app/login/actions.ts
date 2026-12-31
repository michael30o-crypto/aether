"use server";

import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { MAX_PASSWORD_LENGTH, normalizeEmail, verifyPassword } from "@/lib/auth";
import { clearSlots, takeSlot } from "@/lib/limits";
import { createSession, destroySession } from "@/lib/session";

export type LoginState = { error: string | null; email?: string };

export async function login(
  _prev: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Email and password required." };
  if (password.length > MAX_PASSWORD_LENGTH) return { error: "Password is too long.", email };
  if (!(await takeSlot("login", email, 8, 600)) || !(await takeSlot("login-total", "all", 180, 60))) {
    return { error: "Too many sign-in attempts. Try again in 10 minutes.", email };
  }

  const [user] = await db
    .select({ id: schema.users.id, passwordHash: schema.users.passwordHash })
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  // Same error either way — don't leak which emails exist.
  const valid = await verifyPassword(password, user?.passwordHash || `${"0".repeat(32)}:${"0".repeat(128)}`);
  if (!user || !valid)
    return { error: "Wrong email or password.", email };

  await clearSlots("login", email);
  await createSession(user.id);
  redirect("/");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}
