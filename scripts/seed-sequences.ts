/**
 * Seed the three standard ALTIMETER outreach playbooks (MODULE 09).
 * Idempotent — skips any sequence whose name already exists for the org.
 *
 * Usage: npm run seed:sequences   (stop the dev server first — PGlite)
 */
import { and, eq } from "drizzle-orm";
import { db, schema } from "../src/db";

type StepDef = { kind: "call" | "email" | "letter"; daysAfter: number; template: string };

const PLAYBOOKS: { name: string; description: string; steps: StepDef[] }[] = [
  {
    name: "Quiet Owner Outreach",
    description:
      "For owners whose aircraft went quiet — the strongest sell-side signal. Four touches over two weeks.",
    steps: [
      {
        kind: "call",
        daysAfter: 0,
        template:
          "Intro call for {name}. Angle: noticed {aircraft} activity has slowed — market for that airframe is strong right now. Ask about their plans, do NOT pitch a listing on call one.",
      },
      {
        kind: "email",
        daysAfter: 3,
        template:
          "Subject: {aircraft} — current market\n\nHi {name},\n\nFollowing up on my call. Comparable aircraft to {aircraft} have been moving quickly, and inventory is thin. If a sale is even a distant thought, I can put together a no-obligation market valuation this week.\n\nWorth a short call?",
      },
      {
        kind: "call",
        daysAfter: 7,
        template:
          "Second call for {name}. Reference the valuation offer from the email. Goal: get permission to send the valuation — that opens the listing conversation.",
      },
      {
        kind: "letter",
        daysAfter: 14,
        template:
          "Printed letter to {name}. One page: who we are, recent comparable sales for {aircraft}, direct line. Physical mail stands out with owners who screen calls.",
      },
    ],
  },
  {
    name: "New Contact Welcome",
    description:
      "First-touch cadence for freshly added contacts. Three touches in one week.",
    steps: [
      {
        kind: "call",
        daysAfter: 0,
        template:
          "First touch for {name}. Introduce yourself, verify they still own {aircraft}, learn how they use it. Listen 80%, talk 20%.",
      },
      {
        kind: "email",
        daysAfter: 2,
        template:
          "Subject: Good speaking with you\n\nHi {name},\n\nThanks for the time. As mentioned, I track the market for {aircraft} closely — I'll flag anything relevant (comps, demand shifts) as it happens. No spam, only signal.\n\nTalk soon.",
      },
      {
        kind: "call",
        daysAfter: 5,
        template:
          "Follow-up call for {name}. Bring one concrete market fact about {aircraft} as the reason for calling. Ask: any appetite to upgrade or sell in the next 12 months?",
      },
    ],
  },
  {
    name: "Deal Revival",
    description:
      "For contacts whose deal went cold. Three touches over ten days to restart the conversation.",
    steps: [
      {
        kind: "call",
        daysAfter: 0,
        template:
          "Revival call for {name}. Acknowledge the pause directly — 'wanted to check where things stand on {aircraft}'. Find the real blocker: price, timing, or partner.",
      },
      {
        kind: "email",
        daysAfter: 4,
        template:
          "Subject: Where we left off\n\nHi {name},\n\nCircling back on {aircraft}. The market has moved since we last spoke — happy to share updated numbers if the timing is better now.\n\nEither way, good to reconnect.",
      },
      {
        kind: "call",
        daysAfter: 10,
        template:
          "Final revival call for {name}. If no traction: ask permission to check back in a quarter, log not-interested with a 90-day follow-up, and stop the sequence.",
      },
    ],
  },
];

async function main() {
  const [org] = await db.select().from(schema.organizations).limit(1);
  if (!org) throw new Error("No organization seeded. Run: npm run db:seed");

  for (const pb of PLAYBOOKS) {
    const existing = await db
      .select({ id: schema.sequences.id })
      .from(schema.sequences)
      .where(
        and(
          eq(schema.sequences.organizationId, org.id),
          eq(schema.sequences.name, pb.name),
        ),
      )
      .limit(1);
    if (existing.length > 0) {
      console.log(`skip (exists): ${pb.name}`);
      continue;
    }
    const [seq] = await db
      .insert(schema.sequences)
      .values({ organizationId: org.id, name: pb.name, description: pb.description })
      .returning();
    await db.insert(schema.sequenceSteps).values(
      pb.steps.map((s, i) => ({
        sequenceId: seq.id,
        stepNo: i + 1,
        kind: s.kind,
        daysAfter: s.daysAfter,
        template: s.template,
      })),
    );
    console.log(`seeded: ${pb.name} (${pb.steps.length} steps)`);
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
