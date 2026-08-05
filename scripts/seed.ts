/** Seed the default organization and user. Idempotent. */
import { db, schema } from "../src/db";

async function main() {
  const existing = await db.select().from(schema.organizations).limit(1);
  if (existing.length > 0) {
    console.log(`Organization already exists: ${existing[0].name}`);
    return;
  }
  const [org] = await db
    .insert(schema.organizations)
    .values({ name: "HighFort Group" })
    .returning();
  await db.insert(schema.users).values({
    organizationId: org.id,
    email: "michael@altimeter.dev",
    name: "Michael Onyejide",
    role: "owner",
  });
  console.log(`Seeded organization "${org.name}" with owner user.`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
