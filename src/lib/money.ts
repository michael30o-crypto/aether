/** Parse whole dollars without silently turning $4.5M into $45. */
export function parsePrice(raw: string): number | null {
  const match = raw.trim().match(/^\$?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*([mk])?$/i);
  if (!match) return null;
  const suffix = match[2]?.toLowerCase();
  const value = Number(match[1].replaceAll(",", "")) * (suffix === "m" ? 1_000_000 : suffix === "k" ? 1_000 : 1);
  const rounded = Math.round(value);
  return rounded > 0 && Number.isSafeInteger(rounded) ? rounded : null;
}

const compact = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1,
});
const full = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0,
});

export function usd(amount: number, exact = false) {
  return (exact ? full : compact).format(amount);
}
