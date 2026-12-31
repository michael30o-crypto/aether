import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { and, eq, gt, lte } from "drizzle-orm";
import { db, schema } from "@/db";
import { digest, newSessionToken, SESSION_COOKIE, SESSION_DAYS } from "./auth";

export type Session = {
  user: { id: string; name: string; email: string; role: string };
  org: { id: string; name: string };
};

/** Log a user in: persist a session row and set the cookie. */
export async function createSession(userId: string) {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  const jar = await cookies();
  const previous = jar.get(SESSION_COOKIE)?.value;
  await db.transaction(async (tx) => {
    if (previous) await tx.delete(schema.sessions).where(eq(schema.sessions.token, digest(previous)));
    await tx.delete(schema.sessions).where(lte(schema.sessions.expiresAt, new Date()));
    await tx.insert(schema.sessions).values({ userId, token: digest(token), expiresAt });
  });
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
    path: "/",
  });
}

/** The logged-in user + their org, or null. */
export const getSession = cache(async (): Promise<Session | null> => {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;

  const [row] = await db
    .select({
      user: {
        id: schema.users.id,
        email: schema.users.email,
        name: schema.users.name,
        role: schema.users.role,
      },
      org: { id: schema.organizations.id, name: schema.organizations.name },
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .innerJoin(
      schema.organizations,
      eq(schema.organizations.id, schema.users.organizationId),
    )
    .where(and(eq(schema.sessions.token, digest(token)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);

  return row ?? null;
});

/** Pages and actions call this: valid session or bounce to /login. */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

/** Log out: kill the session row and the cookie. */
export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token)
    await db.delete(schema.sessions).where(eq(schema.sessions.token, digest(token)));
  jar.delete(SESSION_COOKIE);
}
