import "./local-only";
import { db, schema } from "../src/db";
import { hashPassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, normalizeEmail } from "../src/lib/auth";

async function main() {
  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).limit(1);
  if (existing) {
    console.log("Local accounts already exist. No accounts changed.");
    return;
  }
  const email = normalizeEmail(process.env.SEED_OWNER_EMAIL ?? "");
  const password = process.env.SEED_OWNER_PASSWORD ?? "";
  if (!email || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error("Set SEED_OWNER_EMAIL and a 12-256 character SEED_OWNER_PASSWORD, or use /signup.");
  }

  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    const [org] = await tx.insert(schema.organizations).values({ name: "Aether" }).returning();
    await tx.insert(schema.users).values({
      organizationId: org.id, email, name: "Local owner", role: "owner", passwordHash,
    });
  });
  console.log("Local workspace created.");
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("Local seed failed:", err.cause ? err.name : err.message);
    process.exit(1);
  },
);
