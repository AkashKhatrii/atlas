import type { Place, PriceInfo } from "@/types/domain";

/**
 * Hand-written editorial content. Geographic facts (coordinates, elevation,
 * population) and photography are imported from Wikidata / Wikimedia Commons
 * by `scripts/import-attractions.ts` and merged at build time.
 */
export type EditorialEntry = Omit<Place, "id" | "facts" | "media" | "coordinates" | "countryCode"> & {
  wikiTitle: string;
};

const AS_OF = "2025-06";

export function estimate(label: string, amount: number, amountMax?: number, extra: Partial<PriceInfo> = {}): PriceInfo {
  return {
    label,
    amount,
    amountMax,
    currency: "CHF",
    confidence: "estimate",
    asOf: AS_OF,
    ...extra,
  };
}

export const free = (label = "Free to visit"): PriceInfo =>
  estimate(label, 0, undefined, { note: "No admission charge for the public areas." });
