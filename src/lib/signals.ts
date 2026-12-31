import type { AircraftSignal } from "./flight-sync";

export function tailLabel(row: Pick<AircraftSignal, "usRegistration" | "nNumber">) {
  return row.usRegistration ? `N${row.nNumber}` : row.nNumber;
}

export function observationDate(date: Date | null) {
  return date ? `${date.toISOString().slice(0, 16).replace("T", " ")} UTC` : "Not recorded";
}

export function describeSignal(row: AircraftSignal) {
  if (row.daysQuiet == null) return { label: "No data", tone: "neutral", confidence: "Unknown", action: "Check coverage and the transponder code." };
  if (row.daysQuiet > 21) return {
    label: `${row.daysQuiet}d since seen`, tone: "attention", confidence: "Limited",
    action: "Check feed coverage and confirm activity with the owner.",
  };
  return { label: "Observed", tone: "positive", confidence: "Observed only", action: "Review the recent observations." };
}
