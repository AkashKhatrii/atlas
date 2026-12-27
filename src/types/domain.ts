import type { RecordedHours } from "@/lib/opening-hours";

export type CountryCode = string;

export const CATEGORIES = ["city", "beach", "nature", "mountain", "lake", "museum", "landmark", "viewpoint"] as const;
export type Category = (typeof CATEGORIES)[number];

export const EXPERIENCE_TYPES = [
  "sightseeing",
  "beach",
  "nature",
  "architecture",
  "museum",
  "shopping",
  "food",
  "nightlife",
  "culture",
  "family",
  "religious",
  "theme-park",
] as const;
export type ExperienceType = (typeof EXPERIENCE_TYPES)[number];

export const EXCLUSIONS = ["religious", "museum", "theme-park"] as const;
export type Exclusion = (typeof EXCLUSIONS)[number];

export type PlaceKind = "destination" | "attraction";
export type SettlementType = "city" | "town" | "village";

export const CURRENCIES = ["CHF", "EUR", "USD", "GBP", "AED", "INR"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export interface LngLat {
  lng: number;
  lat: number;
}

/**
 * How trustworthy a price is. Only `verified` prices come from a provider
 * with an authoritative fare; `estimate` is editorial/heuristic guidance.
 */
export type PriceConfidence = "verified" | "estimate" | "user";

export interface PriceInfo {
  label: string;
  /** Low end of the range, in `currency`. */
  amount: number;
  /** Optional high end of the range. */
  amountMax?: number;
  currency: CurrencyCode;
  confidence: PriceConfidence;
  note?: string;
  sourceUrl?: string;
  /** ISO date (YYYY-MM) the guidance was last reviewed. */
  asOf?: string;
}

export interface MediaAsset {
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  title: string;
  author: string;
  license: string;
  licenseUrl?: string;
  sourceUrl: string;
}

export interface SeasonInfo {
  /** 1–12 */
  months: number[];
  note: string;
}

export interface VisitDuration {
  minHours: number;
  maxHours: number;
  label: string;
}

export interface PlaceFacts {
  wikidataId: string;
  wikipediaUrl?: string;
  wikipediaExtract?: string;
  elevationM?: number;
  population?: number;
  populationYear?: number;
  adminArea?: string;
  /** Date an open-data snapshot was taken (YYYY-MM-DD). Absent for curated places. */
  retrievedAt?: string;
  /** Coordinates as published by Wikidata (P625). */
  coordinates: LngLat;
}

export interface DestinationCosts {
  /** Mid-range double room per night. */
  lodgingPerNight: PriceInfo;
  /** Per person per day, casual + one sit-down meal. */
  foodPerDay: PriceInfo;
  /** Typical daily local transport per person. Absent means use the country baseline. */
  localTransportPerDay?: PriceInfo;
  /** Typical daily sightseeing spend per person. Absent means use the country baseline. */
  sightseeingPerDay?: PriceInfo;
}

/** One part of a multi-part attraction and how it is entered. */
export interface PlaceComponent {
  name: string;
  /** Catalogue slug when the part is also a catalogue attraction. */
  slug?: string;
  /** `included`: covered by the main entry; `separate`: own ticket; `free`: no ticket. */
  entry: "included" | "separate" | "free";
  timedEntry?: boolean;
  note?: string;
}

export interface Place {
  id: string;
  slug: string;
  name: string;
  localName?: string;
  kind: PlaceKind;
  category: Category;
  settlementType?: SettlementType;
  countryCode: CountryCode;
  region: string;
  coordinates: LngLat;
  parentSlug?: string;
  summary: string;
  highlights: string[];
  /** Editorial guidance; absent for open-data places. */
  recommendedDuration?: VisitDuration;
  bestSeason?: SeasonInfo;
  gettingThere: string[];
  tips: string[];
  admission: PriceInfo[];
  costs?: DestinationCosts;
  /** Public transport stop name used by timetable providers. */
  transitStop?: string;
  /** Whether the place can be an overnight base. Absent means unknown. */
  overnightSuitable?: boolean;
  /** Recorded walking demand. Absent means unknown. */
  walkingIntensity?: "low" | "moderate" | "high";
  /** Recorded opening hours (editorial or OpenStreetMap). Absent means unknown; never inferred. */
  openingHours?: RecordedHours;
  /** How the place is usually reached, when recorded. */
  accessMode?: "walk" | "transit" | "road" | "boat" | "cable";
  /**
   * Planning role. A landmark is a geographic feature of a destination or
   * viewpoint, not a separate sightseeing stop. Absent means the planner infers it.
   */
  experienceRole?: "destination" | "landmark" | "viewpoint" | "excursion" | "attraction";
  /** Traveller-facing experience tags used for preferences and exclusions. */
  experienceTypes?: ExperienceType[];
  religious?: boolean;
  themePark?: boolean;
  indoorOutdoor?: "indoor" | "outdoor" | "mixed";
  /** When the experience is at its best, e.g. evening-only shows. Absent means any time. */
  bestTime?: "evening";
  /**
   * Usually done as an overnight trip that includes the night's accommodation (an overnight cruise, a desert
   * camp). It spans the afternoon of one day and the morning of the next, from its parent base.
   */
  overnightExperience?: boolean;
  costCategory?: "free" | "paid" | "unknown";
  nearbySlugs?: string[];
  /**
   * Seen as part of another attraction's visit (a chapel inside a museum route). It is never scheduled as a
   * separate stop and adds no visit time of its own; the parent's visit includes it.
   */
  partOf?: string;
  /** Multi-part site this attraction belongs to (several entries around one square or precinct). */
  complex?: string;
  /** Distinct attractions usually visited together, e.g. on a shared ticket. Neither replaces the other. */
  combinedWith?: string[];
  /** The same physical attraction recorded under another slug. */
  sameAs?: string;
  /** Entry needs a timed reservation booked in advance. */
  timedEntry?: boolean;
  /** How a recorded admission is charged. Absent means per person. */
  admissionUnit?: "person" | "vehicle" | "booking";
  /** Parts with their own entry rules, e.g. a cathedral's dome, bell tower and baptistery. */
  components?: PlaceComponent[];
  /** ISO date before which the place should not be auto-scheduled. */
  closedUntil?: string;
  closureNote?: string;
  cluster?: string;
  /** Reliability of the editorial record. Absent means unknown. */
  sourceReliability?: "curated" | "open-data" | "unknown";
  popularity: number;
  /** 1 = flagship, 3 = niche. Drives zoom visibility. */
  editorialPriority: 1 | 2 | 3;
  facts: PlaceFacts;
  media: MediaAsset[];
  /** Built live from Wikipedia/Wikidata rather than curated by ATLAS. Has no editorial fields. */
  openData?: boolean;
}

export interface Country {
  code: CountryCode;
  name: string;
  slug: string;
  currency: CurrencyCode | string;
  status: "live" | "coming-soon";
  center: LngLat;
  bbox: [number, number, number, number];
  zoom: number;
}
