import "./local-only";
import { asc } from "drizzle-orm";
import { db, schema } from "../src/db";
import { addStarterPlays } from "../src/lib/playbooks";

async function main() {
  const [org] = await db.select().from(schema.organizations).orderBy(asc(schema.organizations.createdAt)).limit(1);
  if (!org) throw new Error("Create a local workspace first.");
  await db.transaction((tx) => addStarterPlays(tx, org.id));
  console.log("Local playbooks ready.");
}

main().then(() => process.exit(0), (error) => {
  console.error("Playbook seed failed:", error.cause ? error.name : error.message);
  process.exit(1);
});
