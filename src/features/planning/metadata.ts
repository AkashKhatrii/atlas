import type { Place } from "@/types/domain";

const ISLAND_COUNTRIES = new Set(["MV", "SC"]);
const GREEK_ISLANDS = new Set(["Crete", "Cyclades", "Dodecanese", "Ionian Islands"]);
const THAI_BOAT_REGIONS = new Set(["Krabi", "Surat Thani", "Trat", "Satun", "Trang", "Phang Nga"]);

export function isCurated(place: Place): boolean {
  return !place.openData;
}

/** Editorially recorded (ATLAS-curated) place, as opposed to a discovered or live open-data one. */
export function isEditorial(place: Place): boolean {
  return isCurated(place) && place.sourceReliability !== "open-data";
}

export function isBaseEligible(place: Place): boolean {
  if (!isCurated(place) || place.kind !== "destination") return false;
  if (place.overnightSuitable === false) return false;
  return true;
}

export interface MetadataCoverage {
  places: number;
  overnightKnown: number;
  durationKnown: number;
  seasonKnown: number;
  walkingKnown: number;
  hoursKnown: number;
  accessKnown: number;
  transitKnown: number;
  reliabilityKnown: number;
}

/** Counts recorded planning fields. Missing values stay unknown. */
export function metadataCoverage(places: Place[]): MetadataCoverage {
  const curated = places.filter(isEditorial);
  const known = (fn: (place: Place) => boolean) => curated.filter(fn).length;
  return {
    places: curated.length,
    overnightKnown: known((place) => place.overnightSuitable !== undefined),
    durationKnown: known((place) => Boolean(place.recommendedDuration)),
    seasonKnown: known((place) => Boolean(place.bestSeason?.months.length)),
    walkingKnown: known((place) => Boolean(place.walkingIntensity)),
    hoursKnown: known((place) => Boolean(place.openingHours)),
    accessKnown: known((place) => Boolean(place.accessMode)),
    transitKnown: known((place) => Boolean(place.transitStop)),
    reliabilityKnown: known((place) => Boolean(place.sourceReliability)),
  };
}

const MOUNTAIN_ACCESS = /cable car|gondola|funicular|cogwheel|cog railway|rack railway|mountain railway|chairlift/i;

/**
 * Summits and other high, weather-exposed viewpoints. City towers, promenades
 * and fountains share the "viewpoint" category but are not mountains.
 */
export function isAlpine(place: Place): boolean {
  if (place.category === "mountain") return true;
  if (place.category !== "viewpoint") return false;
  let alpine = alpineCache.get(place);
  if (alpine === undefined) {
    const elevation = place.facts?.elevationM;
    alpine =
      place.accessMode === "cable" ||
      (elevation !== undefined && elevation >= 900) ||
      MOUNTAIN_ACCESS.test(`${place.summary ?? ""} ${place.gettingThere?.join(" ") ?? ""}`);
    alpineCache.set(place, alpine);
  }
  return alpine;
}
const alpineCache = new WeakMap<Place, boolean>();

export function visitHours(place: Place): number {
  const min = place.recommendedDuration?.minHours;
  if (place.kind === "destination") {
    if (place.settlementType === "village") return 3;
    if (min && min >= 24) return 4;
    return Math.min(Math.max(min ?? 4, 3), 6);
  }
  // Split across the afternoon it starts and the morning it ends; the night is part of the experience.
  if (place.overnightExperience && min) return Math.min(Math.max(Math.ceil(min / 2), 2), 4);
  if (min && min >= 5) return Math.min(min, 8);
  if (min) return Math.min(Math.max(min, 1), 8);
  if (isAlpine(place)) return 4;
  if (place.category === "lake" || place.category === "nature" || place.category === "beach") return 3;
  return 2;
}

export function isFullDay(place: Place): boolean {
  return visitHours(place) >= 5;
}

/** A curated overnight town whose recommended stay is at least a full day. */
export function deservesOvernight(place: Place): boolean {
  if (!isBaseEligible(place)) return false;
  return (place.recommendedDuration?.minHours ?? 0) >= 24;
}

/** Mountain railways, viewpoints and other excursions that should own most of a day. */
export function isMajorExcursion(place: Place): boolean {
  if (place.kind !== "attraction") return false;
  if (isFullDay(place)) return true;
  if (place.experienceRole === "excursion" && visitHours(place) >= 4) return true;
  return isAlpine(place) && visitHours(place) >= 4 && place.editorialPriority <= 2;
}

export type SeasonBand = "best" | "acceptable" | "avoid" | "unknown";

const SEASONAL_OUTDOOR = new Set(["mountain", "viewpoint", "beach", "lake", "nature"]);

/**
 * Best-season months are a preference unless the catalogue describes a real
 * seasonal window. Mountain and viewpoint access, short nature seasons, and
 * notes that say a place is open only in certain months are treated as avoid.
 * Lakes and beaches outside their best months stay acceptable with a penalty.
 * This is not a verified closure calendar.
 */
export function seasonBand(place: Place, month: number | null): SeasonBand {
  if (month === null || !place.bestSeason?.months.length) return "unknown";
  if (place.bestSeason.months.includes(month)) return "best";
  const note = place.bestSeason.note ?? "";
  if (/open only|closed|not accessible|seasonal closure/i.test(note)) return "avoid";
  if (isAlpine(place) || place.category === "lake") return "avoid";
  if (place.category === "nature" && place.bestSeason.months.length <= 4) return "avoid";
  if (SEASONAL_OUTDOOR.has(place.category)) return "acceptable";
  return "acceptable";
}

/** @deprecated Use seasonBand. "poor" means the place should be avoided. */
export function seasonFit(place: Place, month: number | null): "best" | "poor" | "unknown" {
  const band = seasonBand(place, month);
  if (band === "avoid") return "poor";
  if (band === "best") return "best";
  return "unknown";
}

export function isWeatherSensitive(place: Place): boolean {
  return isAlpine(place) || place.category === "beach" || place.category === "lake";
}

export function isDemandingWalk(place: Place): boolean {
  if (place.walkingIntensity) return place.walkingIntensity === "high";
  return isAlpine(place) || place.category === "nature";
}

export function needsWaterTransfer(from: Place, to: Place): boolean {
  if (from.slug === to.slug) return false;
  if (ISLAND_COUNTRIES.has(from.countryCode) && from.countryCode === to.countryCode && from.region !== to.region) return true;
  if (from.countryCode === "MU" && to.countryCode === "MU" && (from.region === "Rodrigues") !== (to.region === "Rodrigues")) return true;
  if (from.countryCode === "GR" && to.countryCode === "GR") {
    const a = GREEK_ISLANDS.has(from.region);
    const b = GREEK_ISLANDS.has(to.region);
    if (a !== b || (a && b && from.region !== to.region)) return true;
  }
  if (from.countryCode === "TH" && to.countryCode === "TH") {
    const boat = (p: Place) => p.slug.startsWith("ko-") || p.slug === "railay" || THAI_BOAT_REGIONS.has(p.region) && p.category === "beach";
    if ((from.slug.startsWith("ko-") || to.slug.startsWith("ko-") || from.slug === "railay" || to.slug === "railay") && from.region !== to.region) {
      return true;
    }
    if (boat(from) && boat(to) && from.region !== to.region) return true;
  }
  return false;
}

export function isIslandCountry(code: string): boolean {
  return code === "MV" || code === "SC" || code === "MU";
}

/** Defining experiences for a first visit, used when the traveller names no interests. */
export function signatureCategories(countryCode: string): string[] {
  const signatures: Record<string, string[]> = {
    CH: ["mountain", "lake", "viewpoint", "landmark", "nature"],
    AT: ["mountain", "lake", "landmark", "nature"],
    IT: ["landmark", "museum", "viewpoint"],
    FR: ["landmark", "museum", "viewpoint"],
    ES: ["landmark", "museum", "beach"],
    DE: ["landmark", "museum", "city"],
    NL: ["landmark", "museum"],
    GB: ["landmark", "museum"],
    CZ: ["landmark", "city"],
    PT: ["landmark", "beach", "viewpoint"],
    GR: ["landmark", "beach", "viewpoint"],
    TH: ["landmark", "beach", "city"],
    LK: ["landmark", "nature", "beach"],
    AE: ["landmark", "city"],
    MV: ["beach", "nature"],
    MU: ["beach", "nature"],
    SC: ["beach", "nature"],
  };
  return signatures[countryCode] ?? ["landmark", "museum", "viewpoint"];
}

export function isLargeCountry(code: string): boolean {
  return ["TH", "ES", "FR", "IT", "GB", "DE", "GR", "LK", "PT"].includes(code);
}

export function gatewayScore(place: Place): number {
  const city = place.settlementType === "city" ? 20 : 0;
  const hub = place.transitStop ? 8 : 0;
  return place.popularity + city + hub + (place.editorialPriority === 1 ? 10 : 0);
}
