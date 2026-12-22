import type { TravelMode } from "@/features/itineraries/types";
import type { PriceInfo } from "@/types/domain";

/**
 * Per-kilometre cost heuristics used only when no provider fare exists.
 * Rough guidance for budgeting; always labelled as an estimate.
 */
const PER_KM_CHF: Record<TravelMode, { rate: number; unit: "person" | "vehicle"; note: string }> = {
  transit: {
    rate: 0.32,
    unit: "person",
    note: "Approximate full-fare 2nd class rate per km. Half Fare Card or travel passes reduce this substantially; mountain railways are priced separately.",
  },
  driving: {
    rate: 0.22,
    unit: "vehicle",
    note: "Approximate fuel cost per km. Excludes rental, parking and the Swiss motorway vignette.",
  },
  cycling: { rate: 0, unit: "person", note: "No transport cost assumed." },
  walking: { rate: 0, unit: "person", note: "No transport cost assumed." },
};

export function estimateLegCost(mode: TravelMode, distanceKm: number): PriceInfo | null {
  const p = PER_KM_CHF[mode];
  if (p.rate === 0) return null;
  const amount = Math.round(distanceKm * p.rate);
  return {
    label: p.unit === "person" ? "Estimated fare per person" : "Estimated fuel per vehicle",
    amount,
    currency: "CHF",
    confidence: "estimate",
    note: p.note,
  };
}

export const costUnit = (mode: TravelMode) => PER_KM_CHF[mode].unit;
