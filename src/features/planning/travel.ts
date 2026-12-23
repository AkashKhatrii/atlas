import { estimateJourney } from "@/features/transport/estimate";
import type { TravelMode } from "@/features/itineraries/types";
import type { Place } from "@/types/domain";
import type { TravelEstimate, TravelLookup } from "./types";

export function travelKey(from: string, to: string, mode: TravelMode): string {
  return `${from}>${to}|${mode}`;
}

/** Human label that never calls a geographic estimate a timetable. */
export function travelProvenanceLabel(verification: TravelEstimate["verification"]): string {
  if (verification === "timetable") return "timetable";
  if (verification === "provider") return "live route estimate";
  if (verification === "cached") return "cached route";
  return "estimate";
}

export function weakestVerification(
  hops: { verification: TravelEstimate["verification"] }[],
): TravelEstimate["verification"] {
  if (!hops.length) return "estimate";
  if (hops.some((hop) => hop.verification === "estimate")) return "estimate";
  if (hops.some((hop) => hop.verification === "cached")) return "cached";
  if (hops.some((hop) => hop.verification === "provider")) return "provider";
  return "timetable";
}

/** Door-to-door estimate from ATLAS's transport model (see `features/transport/estimate`). */
export function estimateTravel(from: Place, to: Place, mode: TravelMode): TravelEstimate {
  const journey = estimateJourney(from, to, mode);
  return {
    fromSlug: from.slug,
    toSlug: to.slug,
    mode,
    distanceKm: journey.distanceKm,
    durationMin: journey.totalMin,
    transfers: journey.transfers,
    verification: "estimate",
    provider: "atlas-estimate",
    notes: journey.notes,
    journey,
  };
}

export function createTravelLookup(overrides?: Map<string, TravelEstimate>): TravelLookup {
  const cache = new Map<string, TravelEstimate>();
  return (from, to, mode) => {
    const key = travelKey(from.slug, to.slug, mode);
    const hit = overrides?.get(key) ?? cache.get(key);
    if (hit) return hit;
    const estimate = estimateTravel(from, to, mode);
    cache.set(key, estimate);
    return estimate;
  };
}

export function maxDayTripMin(pace: "relaxed" | "balanced" | "packed", requested?: number | null): number {
  if (requested && requested > 0) return requested;
  return pace === "relaxed" ? 75 : pace === "packed" ? 140 : 110;
}

/** Longest hop that can still share a day with light sightseeing. */
export function maxSharedTravelMin(pace: "relaxed" | "balanced" | "packed"): number {
  return pace === "relaxed" ? 120 : pace === "packed" ? 180 : 150;
}

/** Longest hop that can be the main event of a transfer day. */
export function maxTransferDayMin(pace: "relaxed" | "balanced" | "packed"): number {
  return pace === "relaxed" ? 280 : pace === "packed" ? 420 : 360;
}
