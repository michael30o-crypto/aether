import { and, eq } from "drizzle-orm";
import { schema, type Database } from "../db";

type StepDef = { kind: "call" | "email" | "letter"; daysAfter: number; template: string };

const PLAYBOOKS: { name: string; description: string; steps: StepDef[] }[] = [
  {
    name: "Quiet Owner Outreach",
    description:
      "Check a change in observed activity before discussing a sale.",
    steps: [
      {
        kind: "call",
        daysAfter: 0,
        template:
          "Call {name} to check whether their plans for {aircraft} have changed. Confirm the aircraft is still theirs before discussing a sale.",
      },
      {
        kind: "email",
        daysAfter: 3,
        template:
          "Subject: Market information for {aircraft}\n\nHi {name},\n\nWould a summary of recent asking prices and reported sales for {aircraft} be useful? I can send one this week.",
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
          "Subject: Following up on {aircraft}\n\nHi {name},\n\nWhich aircraft or price changes would you like me to keep an eye on for you?",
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
          "Subject: Checking in about {aircraft}\n\nHi {name},\n\nIs this a good time to revisit {aircraft}, or would you prefer I check back later?",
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

export async function addStarterPlays(db: Database, organizationId: string) {
  for (const pb of PLAYBOOKS) {
    const existing = await db
      .select({ id: schema.sequences.id })
      .from(schema.sequences)
      .where(
        and(
          eq(schema.sequences.organizationId, organizationId),
          eq(schema.sequences.name, pb.name),
        ),
      )
      .limit(1);
    if (existing.length > 0) continue;
    const [seq] = await db
      .insert(schema.sequences)
      .values({ organizationId, name: pb.name, description: pb.description })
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
  }
}
