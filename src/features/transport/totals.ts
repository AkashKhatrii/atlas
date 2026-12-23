import type { Journey, JourneyBasis, TransportMode } from "./types";

/** One routed leg as stored on a trip: door-to-door minutes plus the optional breakdown. */
export interface TravelLegRecord {
  durationMin: number;
  distanceKm: number;
  journey?: Journey;
  basis?: JourneyBasis;
}

/**
 * Canonical travel totals. Every figure ATLAS shows (route overview, day travel, trip travel) is a sum over
 * the same leg records, each leg counted once:
 * - `totalMin`: door-to-door minutes (onboard + access + transfers + buffers). Never includes visit time.
 * - `onboardMin`: time actually on a train, bus, boat or in a car.
 * - `intercityMin`: door-to-door minutes of legs over `INTERCITY_KM` (base changes and day trips).
 * - `distanceKm`: route distance along each leg (estimated legs use the model's distance).
 * An outbound and a return trip are two legs; the same leg is never added twice.
 */
export interface TravelSummary {
  legs: number;
  totalMin: number;
  onboardMin: number;
  accessMin: number;
  transferMin: number;
  bufferMin: number;
  distanceKm: number;
  intercityMin: number;
  localMin: number;
  byMode: Partial<Record<TransportMode, number>>;
  byBasis: Record<JourneyBasis, number>;
  /** Legs that have no route yet; their time is not in the totals. */
  pendingLegs: number;
}

export const INTERCITY_KM = 30;

export function summarizeTravel(legs: readonly (TravelLegRecord | null | undefined)[]): TravelSummary {
  const summary: TravelSummary = {
    legs: 0,
    totalMin: 0,
    onboardMin: 0,
    accessMin: 0,
    transferMin: 0,
    bufferMin: 0,
    distanceKm: 0,
    intercityMin: 0,
    localMin: 0,
    byMode: {},
    byBasis: { scheduled: 0, estimated: 0, demo: 0 },
    pendingLegs: 0,
  };
  for (const leg of legs) {
    if (!leg) {
      summary.pendingLegs++;
      continue;
    }
    const journey = leg.journey;
    const total = leg.durationMin;
    summary.legs++;
    summary.totalMin += total;
    summary.onboardMin += journey ? journey.onboardMin : total;
    summary.accessMin += journey?.accessMin ?? 0;
    summary.transferMin += journey?.transferMin ?? 0;
    summary.bufferMin += journey?.bufferMin ?? 0;
    summary.distanceKm += leg.distanceKm;
    if (leg.distanceKm >= INTERCITY_KM) summary.intercityMin += total;
    else summary.localMin += total;
    const mode = journey?.mode;
    if (mode) summary.byMode[mode] = (summary.byMode[mode] ?? 0) + total;
    summary.byBasis[leg.basis ?? journey?.basis ?? "demo"]++;
  }
  summary.distanceKm = Math.round(summary.distanceKm * 10) / 10;
  return summary;
}
