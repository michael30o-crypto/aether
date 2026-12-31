export const STAGES = [
  "lead",
  "qualified",
  "offer",
  "diligence",
  "closing",
] as const;

export const stageLabels: Record<(typeof STAGES)[number], string> = {
  lead: "Lead",
  qualified: "Qualified",
  offer: "Offer",
  diligence: "Diligence",
  closing: "Closing",
};
