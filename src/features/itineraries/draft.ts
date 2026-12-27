import { optimisePath } from "@/features/ai/order";
import { planTrip } from "@/features/planning/engine";
import type { BudgetLevel, StayStyle, TripRequest, WalkingTolerance } from "@/features/planning/types";
import { haversineKm } from "@/lib/geo";
import type { Category, Place } from "@/types/domain";
import type { TravelMode, Trip } from "./types";

export const PACES = ["relaxed", "balanced", "packed"] as const;
export type Pace = (typeof PACES)[number];

export interface DraftAnswers {
  countries: string[];
  days: number;
  startDate: string | null;
  travelers: number;
  mode: TravelMode;
  pace: Pace;
  interests: Category[];
  exclusions?: TripRequest["exclusions"];
  preferences?: TripRequest["preferences"];
  firstVisit?: boolean;
  party?: TripRequest["party"];
  name?: string;
  originPlace?: string | null;
  arrivalPlace?: string | null;
  departurePlace?: string | null;
  arrivalTime?: string | null;
  departureTime?: string | null;
  visitAllCountries?: boolean;
  stayStyle?: StayStyle;
  walkingTolerance?: WalkingTolerance;
  maxTravelMin?: number | null;
  earlyStarts?: boolean;
  budget?: BudgetLevel | null;
}

export interface DraftResult {
  trip: Trip;
  /** Honest notes about compromises, e.g. too few places for the days asked. */
  warnings: string[];
  assumptions?: string[];
  quality?: { score: number; emptyDays: number; stayChanges: number; totalTravelMin: number };
}

/**
 * Builds a first draft from the Plan a trip answers using the structured
 * planning engine: regions first, then overnight bases, then realistic days.
 */
export function buildDraftTrip(answers: DraftAnswers, places: Place[], countryNames: Record<string, string>): DraftResult {
  const planned = planTrip(answers as TripRequest, places, countryNames);
  return {
    trip: planned.trip,
    warnings: planned.warnings,
    assumptions: planned.assumptions,
    quality: {
      score: planned.quality.score,
      emptyDays: planned.quality.emptyDays,
      stayChanges: planned.quality.stayChanges,
      totalTravelMin: planned.quality.totalTravelMin,
    },
  };
}

/** Splits `days` across `count` bases as evenly as possible, extra days to the earlier ones. */
export function splitDays(days: number, count: number): number[] {
  const base = Math.floor(days / count);
  const extra = days % count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

const pathKm = (path: { coordinates: Place["coordinates"] }[]) =>
  path.slice(1).reduce((sum, p, i) => sum + haversineKm(path[i].coordinates, p.coordinates), 0);

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}

/** Shortest straight-line order through the bases: exact for small trips, heuristic beyond. */
export function shortestOrder<T extends { slug: string; coordinates: Place["coordinates"] }>(bases: T[]): T[] {
  if (bases.length <= 2) return bases;
  if (bases.length <= 7) {
    return permutations(bases).reduce((best, path) => (pathKm(path) < pathKm(best) ? path : best));
  }
  const bySlug = new Map(bases.map((b) => [b.slug, b]));
  let best: T[] = bases;
  for (const start of bases) {
    const path = optimisePath([start, ...bases.filter((b) => b !== start)]).map((p) => bySlug.get(p.slug)!);
    if (pathKm(path) < pathKm(best)) best = path;
  }
  return best;
}
