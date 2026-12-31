import { eq, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { digest } from "./auth";

const limits = schema.actionLimits;

/** One atomic window per key across all web workers. Never persist the raw email or link. */
export async function takeSlot(scope: string, identity: string, max: number, seconds: number) {
  const key = digest(`${scope}:${identity}`);
  const expired = sql`${limits.resetAt} <= now()`;
  const reset = sql`now() + ${seconds} * interval '1 second'`;
  const [row] = await db.insert(limits)
    .values({ key, attempts: 1, resetAt: reset })
    .onConflictDoUpdate({
      target: limits.key,
      set: {
        attempts: sql`case when ${expired} then 1 else ${limits.attempts} + 1 end`,
        resetAt: sql`case when ${expired} then ${reset} else ${limits.resetAt} end`,
      },
      setWhere: or(expired, lt(limits.attempts, max)),
    })
    .returning({ attempts: limits.attempts });
  if (row?.attempts === 1) await db.delete(limits).where(expired);
  return Boolean(row);
}

export async function clearSlots(scope: string, identity: string) {
  await db.delete(limits).where(eq(limits.key, digest(`${scope}:${identity}`)));
}
