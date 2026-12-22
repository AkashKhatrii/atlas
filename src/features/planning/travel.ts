import { haversineKm } from "@/lib/geo";
import type { TravelMode } from "@/features/itineraries/types";
import type { Place } from "@/types/domain";
import { isAlpine, needsWaterTransfer } from "./metadata";
import type { TravelEstimate, TravelLookup } from "./types";

const PROFILE: Record<TravelMode, { detour: number; localKmh: number; interKmh: number; overheadMin: number }> = {
  driving: { detour: 1.35, localKmh: 38, interKmh: 68, overheadMin: 8 },
  transit: { detour: 1.3, localKmh: 32, interKmh: 62, overheadMin: 12 },
  cycling: { detour: 1.25, localKmh: 15, interKmh: 16, overheadMin: 4 },
  walking: { detour: 1.2, localKmh: 4.5, interKmh: 4.5, overheadMin: 0 },
};

/** Straight-line km covered at city speed before a hop reaches the intercity network or highway. */
const URBAN_KM = 5;
/**
 * Straight-line km/h between towns, calibrated against typical timetables:
 * dense rail networks are fast, bus-led and hilly networks are slow.
 */
const TRANSIT_KMH: Record<string, number> = {
  CH: 65, AT: 70, NL: 75, BE: 75, DE: 75, FR: 75, IT: 75, ES: 75, GB: 75, PT: 65, CZ: 65,
  AE: 75, GR: 45, TH: 45, LK: 30, MU: 35, SC: 30, MV: 30,
};
const DEFAULT_TRANSIT_KMH = 55;
/** High-speed rail makes long hops much faster than regional trains. */
const HIGH_SPEED_RAIL = new Set(["IT", "FR", "ES", "DE", "GB", "NL", "BE", "AT"]);
const HIGH_SPEED_KMH = 170;
const HIGH_SPEED_MIN_KM = 150;
const DRIVING_KMH: Record<string, number> = { CH: 55, AT: 60, LK: 30, TH: 55, GR: 50, MU: 40, SC: 30, MV: 30 };
const DEFAULT_DRIVING_KMH = 70;
const CLIMB_THRESHOLD_M = 400;
const CLIMB_MIN_PER_KM = 40;

const ROAD_ACCESS = /\b(taxi|car|by road|drive|driving|tour|tours|pick-?up|jeep|4x4|ride-hail|tuk-tuk|scooter|private transfer)\b/i;
const PUBLIC_ACCESS = /\b(metro|train|tram|bus|rail|railway|ferry|boat|abra|funicular|cable car|gondola|bts|mrt|station)\b/i;

/** Reached by road only, from the access mode or the catalogue's own getting-there notes. */
function roadOnly(place: Place): boolean {
  if (place.accessMode) return place.accessMode === "road";
  if (place.kind !== "attraction") return false;
  let road = roadCache.get(place);
  if (road === undefined) {
    const text = place.gettingThere?.join(" ") ?? "";
    road = ROAD_ACCESS.test(text) && !PUBLIC_ACCESS.test(text);
    roadCache.set(place, road);
  }
  return road;
}
const roadCache = new WeakMap<Place, boolean>();

function elevationGainM(from: Place, to: Place): number {
  const a = from.facts?.elevationM;
  const b = to.facts?.elevationM;
  return a === undefined || b === undefined ? 0 : Math.abs(a - b);
}

/** In-vehicle minutes: city speed for the first stretch, then the country's intercity speed. */
function movingMinutes(straightKm: number, mode: TravelMode, from: Place, to: Place): number {
  const profile = PROFILE[mode];
  const urbanKmh = profile.localKmh / profile.detour;
  if (mode === "walking" || mode === "cycling") return (straightKm / urbanKmh) * 60;
  const urban = Math.min(straightKm, URBAN_KM);
  const rest = straightKm - urban;
  const speedIn = (code: string) =>
    mode === "transit" ? (TRANSIT_KMH[code] ?? DEFAULT_TRANSIT_KMH) : (DRIVING_KMH[code] ?? DEFAULT_DRIVING_KMH);
  let interKmh = (speedIn(from.countryCode) + speedIn(to.countryCode)) / 2;
  if (mode === "transit" && straightKm >= HIGH_SPEED_MIN_KM && HIGH_SPEED_RAIL.has(from.countryCode) && HIGH_SPEED_RAIL.has(to.countryCode)) {
    interKmh = HIGH_SPEED_KMH;
  }
  return (urban / urbanKmh) * 60 + (rest / interKmh) * 60;
}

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

export function estimateTravel(from: Place, to: Place, mode: TravelMode): TravelEstimate {
  if (from.slug === to.slug) {
    return {
      fromSlug: from.slug,
      toSlug: to.slug,
      mode,
      distanceKm: 0,
      durationMin: 0,
      transfers: 0,
      verification: "estimate",
      provider: "atlas-estimate",
      notes: ["Same place."],
    };
  }

  const straight = haversineKm(from.coordinates, to.coordinates);
  const water = needsWaterTransfer(from, to);
  const crossBorder = from.countryCode !== to.countryCode;
  const sameRegion = from.region === to.region && from.countryCode === to.countryCode;
  // Places reached by taxi, car or tour are a drive even on a public-transport trip.
  const roadTransfer = mode === "transit" && (roadOnly(to) || roadOnly(from));
  const effectiveMode: TravelMode = roadTransfer ? "driving" : mode;
  const profile = PROFILE[effectiveMode];
  const distanceKm = Math.round(straight * (water ? 1.15 : profile.detour) * 10) / 10;
  let durationMin = water
    ? Math.round((distanceKm / 22) * 60 + 20)
    : Math.round(movingMinutes(straight, effectiveMode, from, to) + (sameRegion ? profile.overheadMin : 20));  let transfers = sameRegion ? 0 : 1;
  const notes = ["Estimated travel time from map distance and typical speeds. Not a verified timetable or road route."];
  if (roadTransfer) notes.push("This place is usually reached by taxi, car or tour, so the time assumes a road transfer.");
  const climb = from.kind === "destination" && to.kind === "destination" ? elevationGainM(from, to) : 0;
  if (climb >= CLIMB_THRESHOLD_M) {
    // Short climbs are usually a direct cable car or rack railway, so the penalty scales with the hop.
    durationMin += Math.round(Math.min((climb / 1000) * CLIMB_MIN_PER_KM, straight));
    notes.push("Includes extra time for the climb between valley and mountain towns.");
  }

  if (water) {
    durationMin += 75;
    transfers += 1;
    notes.push("This hop likely needs a ferry, boat or island transfer. The connection is unverified.");
  }
  if (!water && straight > 350 && mode === "transit") {
    // A rail-speed extrapolation over hundreds of kilometres is not a usable plan.
    // Use a labelled long-haul estimate with airport or station buffers instead.
    durationMin = Math.round(150 + (straight / 750) * 60);
    transfers = Math.max(transfers, 1);
    notes.push("This is a long-haul transfer. Flight or overnight times are unverified.");
  } else if (!water && straight > 350) {
    durationMin = Math.max(durationMin, 240);
    notes.push("This is a long-haul transfer. Flight or overnight times are unverified.");
  }
  if (crossBorder) {
    durationMin += 40;
    transfers += 1;
    notes.push("Cross-border travel includes an estimated transfer and waiting buffer.");
  }
  if (from.countryCode === "TH" && to.countryCode === "TH" && from.region !== to.region && (from.category === "beach" || to.category === "beach" || from.slug.startsWith("ko-") || to.slug.startsWith("ko-"))) {
    durationMin += 90;
    transfers += 1;
    notes.push("Travel between Thai beach regions often needs a road, pier or boat connection. This time is unverified.");
  }
  if (isAlpine(to) && to.kind === "attraction") {
    durationMin += 20;
    notes.push("Mountain access time is included as an estimate; cable cars and weather can change it.");
  }
  if (mode === "walking" && distanceKm > 8) {
    durationMin = Math.max(durationMin, Math.round((distanceKm / 4.5) * 60));
    notes.push("This distance is long on foot.");
  }
  if (mode === "cycling" && distanceKm > 40) notes.push("This is a long ride for one day.");

  return {
    fromSlug: from.slug,
    toSlug: to.slug,
    mode,
    distanceKm,
    durationMin: Math.max(5, durationMin),
    transfers,
    verification: "estimate",
    provider: "atlas-estimate",
    notes,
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
