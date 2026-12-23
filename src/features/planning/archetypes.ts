import { discoveredSnapshots } from "@/data/discovered";
import type { Place } from "@/types/domain";
import { isAlpine } from "./metadata";
import type { RegionCluster } from "./types";

export type TravelArchetype =
  | "alpine"
  | "island"
  | "compact-rail"
  | "large-multi-region"
  | "coastal"
  | "urban-cultural"
  | "long-distance";

const COUNTRY_ARCHETYPES: Record<string, TravelArchetype[]> = {
  CH: ["alpine", "compact-rail"],
  AT: ["alpine", "compact-rail"],
  NL: ["compact-rail", "urban-cultural"],
  BE: ["compact-rail", "urban-cultural"],
  CZ: ["compact-rail", "urban-cultural"],
  DE: ["large-multi-region", "compact-rail", "urban-cultural"],
  FR: ["large-multi-region", "urban-cultural", "coastal"],
  IT: ["large-multi-region", "urban-cultural", "coastal"],
  ES: ["large-multi-region", "coastal", "urban-cultural"],
  PT: ["coastal", "urban-cultural", "compact-rail"],
  GB: ["large-multi-region", "compact-rail", "urban-cultural"],
  GR: ["island", "coastal", "large-multi-region"],
  TH: ["large-multi-region", "coastal", "long-distance"],
  LK: ["coastal", "long-distance"],
  AE: ["urban-cultural", "long-distance"],
  MV: ["island", "coastal"],
  MU: ["island", "coastal"],
  SC: ["island", "coastal"],
};

/**
 * Archetypes inferred from a discovered snapshot (see `inferArchetypes`). Used for countries without a
 * curated catalogue, so an uncurated country gets the same kind of reasoning as a curated one.
 */
const DISCOVERED_ARCHETYPES: Record<string, TravelArchetype[]> = Object.fromEntries(
  discoveredSnapshots.map((snapshot) => [snapshot.country.code, snapshot.archetypes]),
);

export function countryArchetypes(code: string): TravelArchetype[] {
  return COUNTRY_ARCHETYPES[code] ?? DISCOVERED_ARCHETYPES[code] ?? ["urban-cultural"];
}

export function regionArchetypes(cluster: RegionCluster): TravelArchetype[] {
  const found = new Set<TravelArchetype>(countryArchetypes(cluster.countryCode));
  if (cluster.places.some(isAlpine)) found.add("alpine");
  if (cluster.places.some((place) => place.category === "beach" || place.category === "lake")) found.add("coastal");
  if (cluster.places.some((place) => place.category === "museum" || place.category === "landmark" || place.settlementType === "city")) {
    found.add("urban-cultural");
  }
  if (cluster.places.some((place) => place.slug.startsWith("ko-") || place.category === "beach") && countryArchetypes(cluster.countryCode).includes("island")) {
    found.add("island");
  }
  return [...found];
}

export function tripArchetypes(countries: string[], clusters: RegionCluster[] = []): TravelArchetype[] {
  const found = new Set<TravelArchetype>();
  for (const code of countries) for (const item of countryArchetypes(code)) found.add(item);
  for (const cluster of clusters) for (const item of regionArchetypes(cluster)) found.add(item);
  if (countries.length > 1) found.add("long-distance");
  return [...found];
}

/** Local hop that can still belong to one overnight area, derived from mode and destination type. */
export function localConnectionMin(mode: "driving" | "transit" | "walking" | "cycling", archetypes: TravelArchetype[]): number {
  const modeBase = mode === "walking" ? 25 : mode === "cycling" ? 35 : mode === "driving" ? 40 : 45;
  if (archetypes.includes("island")) return Math.min(modeBase, 35);
  if (archetypes.includes("compact-rail")) return modeBase + 10;
  if (archetypes.includes("alpine")) return modeBase;
  return modeBase;
}

/** Longest transfer that can still be the main event of one travel day. */
export function travelDayBudgetMin(
  pace: "relaxed" | "balanced" | "packed",
  archetypes: TravelArchetype[],
): number {
  const paceBudget = pace === "relaxed" ? 280 : pace === "packed" ? 420 : 360;
  if (archetypes.includes("island")) return Math.min(paceBudget, 240);
  if (archetypes.includes("long-distance") || archetypes.includes("large-multi-region")) return paceBudget + 60;
  return paceBudget;
}

export function meaningfulDaysPerCountry(archetypes: TravelArchetype[], days: number, countryCount: number): number {
  if (countryCount <= 1) return 1;
  if (archetypes.includes("compact-rail") && days >= countryCount * 3) return 3;
  return 2;
}

export function placeArchetypeHint(place: Place): TravelArchetype | null {
  if (isAlpine(place)) return "alpine";
  if (place.category === "beach") return "coastal";
  if (place.settlementType === "city") return "urban-cultural";
  return null;
}
