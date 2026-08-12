import { sql } from "drizzle-orm";
import { db } from "../src/db";

async function main() {
  const t1 = await db.execute(sql`select count(*)::int as n from share_links`);
  console.log("share_links rows:", (t1.rows[0] as { n: number }).n);
  const t2 = await db.execute(sql`select count(*)::int as n from faa_registrations`);
  console.log("faa_registrations rows:", (t2.rows[0] as { n: number }).n);
  const t3 = await db.execute(sql`select count(*)::int as n from world_aircraft`);
  console.log("world_aircraft rows:", (t3.rows[0] as { n: number }).n);
  const t4 = await db.execute(sql`select count(*)::int as n from flight_activity`);
  console.log("flight_activity rows:", (t4.rows[0] as { n: number }).n);
  process.exit(0);
}

main();
