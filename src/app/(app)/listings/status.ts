export const NEXT_STATUS: Record<string, string[]> = {
  active: ["under-contract", "off-market"],
  "under-contract": ["sold", "active"],
  sold: [],
  "off-market": ["active"],
};
