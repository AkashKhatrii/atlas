/**
 * Generic destination discovery for countries ATLAS has no curated catalogue for.
 *
 * A discovery run (scripts/discover-destination.ts) queries Wikidata for notable places in a country and
 * stores them as a snapshot in src/data/discovered. This module turns those records into planner places.
 * Everything here is country-agnostic: the same mapping and archetype inference run for every country.
 *
 * Discovered places are estimates of what is worth visiting. They have no ATLAS-checked visit lengths,
 * opening hours, seasons or prices, so the planner treats them as provisional (see `sourceReliability`).
 */
import type { Category, Place, SettlementType } from "@/types/domain";
import { haversineKm, type BBox } from "@/lib/geo";
import type { LngLat } from "@/types/domain";
import type { TravelArchetype } from "@/features/planning/archetypes";

/** One Wikidata item as returned by the discovery query, already reduced to its best type. */
export interface DiscoveredRecord {
  wikidataId: string;
  label: string;
  description?: string;
  lat: number;
  lng: number;
  kind: "city" | "attraction";
  category: Category;
  settlementType?: SettlementType;
  /** Wikidata's type was an island (e.g. Q23442). Used for archetype inference only. */
  island?: boolean;
  /** Wikidata's type was a church building. Recorded as religious for exclusions. */
  religious?: boolean;
  /** Number of Wikipedia language editions: a generic popularity signal. */
  sitelinks: number;
  /** Administrative area (Wikidata P131), used as the region for clustering. */
  region?: string;
  wikipediaUrl?: string;
}

export interface DiscoveredSnapshot {
  country: { code: string; name: string; currency: string; center: LngLat; bbox: BBox };
  /** Date the snapshot was taken (YYYY-MM-DD). */
  retrievedAt: string;
  source: string;
  archetypes: TravelArchetype[];
  places: DiscoveredRecord[];
}

/** Wikidata types ATLAS maps, most specific first. The discovery query selects one type per item by this order. */
export const DISCOVERY_TYPES: { qid: string; kind: "city" | "attraction"; category: Category; settlementType?: SettlementType; island?: boolean; religious?: boolean; label: string }[] = [
  { qid: "Q515", kind: "city", category: "city", settlementType: "city", label: "city" },
  { qid: "Q1549591", kind: "city", category: "city", settlementType: "city", label: "big city" },
  { qid: "Q3957", kind: "city", category: "city", settlementType: "town", label: "town" },
  { qid: "Q570116", kind: "attraction", category: "landmark", label: "tourist attraction" },
  { qid: "Q33506", kind: "attraction", category: "museum", label: "museum" },
  { qid: "Q46169", kind: "attraction", category: "nature", label: "national park" },
  { qid: "Q8502", kind: "attraction", category: "mountain", label: "mountain" },
  { qid: "Q23397", kind: "attraction", category: "lake", label: "lake" },
  { qid: "Q23442", kind: "attraction", category: "beach", island: true, label: "island" },
  { qid: "Q40080", kind: "attraction", category: "beach", label: "beach" },
  { qid: "Q34038", kind: "attraction", category: "nature", label: "waterfall" },
  { qid: "Q22698", kind: "attraction", category: "nature", label: "park" },
  { qid: "Q839954", kind: "attraction", category: "landmark", label: "archaeological site" },
  { qid: "Q23413", kind: "attraction", category: "landmark", label: "castle" },
  { qid: "Q16970", kind: "attraction", category: "landmark", religious: true, label: "church building" },
  { qid: "Q44539", kind: "attraction", category: "landmark", religious: true, label: "Buddhist temple" },
  { qid: "Q845945", kind: "attraction", category: "landmark", religious: true, label: "Shinto shrine" },
  { qid: "Q12518", kind: "attraction", category: "viewpoint", label: "tower" },
  { qid: "Q1107656", kind: "attraction", category: "nature", label: "garden" },
];

/** Maps a Wikidata type QID to the discovery type, or null for types ATLAS doesn't use. */
export function discoveryTypeOf(qid: string) {
  return DISCOVERY_TYPES.find((t) => t.qid === qid) ?? null;
}

export function slugify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Popularity from Wikipedia language editions, on the planner's 0–100 scale. Log-scaled so a few giants don't flatten the rest. */
export function popularityFromSitelinks(sitelinks: number): number {
  return Math.min(100, Math.round(18 * Math.log10(Math.max(1, sitelinks) + 1) * 2));
}

/**
 * Removes records that describe the same place: the same Wikidata item twice, or two items with the same
 * name within about 1.5 km (for example a station and its town). The better-attested record is kept.
 */
export function dedupeRecords(records: DiscoveredRecord[]): DiscoveredRecord[] {
  const byId = new Map<string, DiscoveredRecord>();
  for (const record of records) {
    const existing = byId.get(record.wikidataId);
    if (!existing || record.sitelinks > existing.sitelinks) byId.set(record.wikidataId, record);
  }
  const kept: DiscoveredRecord[] = [];
  for (const record of [...byId.values()].sort((a, b) => b.sitelinks - a.sitelinks || a.wikidataId.localeCompare(b.wikidataId))) {
    const name = slugify(record.label);
    const twin = kept.find((other) => slugify(other.label) === name && haversineKm(other, record) <= 1.5);
    if (!twin) kept.push(record);
  }
  return kept;
}

/** Turns a discovery record into a planner place. Fields without a source stay absent. */
export function toDiscoveredPlace(
  record: DiscoveredRecord,
  countryCode: string,
  countryName: string,
  taken: Set<string>,
  retrievedAt?: string,
): Place {
  const base = `${countryCode.toLowerCase()}-${slugify(record.label) || record.wikidataId.toLowerCase()}`;
  const slug = taken.has(base) ? `${base}-${record.wikidataId.toLowerCase()}` : base;
  taken.add(slug);
  const coordinates: LngLat = { lat: record.lat, lng: record.lng };
  return {
    id: slug,
    slug,
    name: record.label,
    kind: record.kind === "city" ? "destination" : "attraction",
    category: record.category,
    settlementType: record.settlementType,
    countryCode,
    region: record.region ?? countryName,
    coordinates,
    summary: record.description ? capitalise(record.description) : `${record.label} in ${countryName}.`,
    highlights: [],
    gettingThere: [],
    tips: [],
    admission: [],
    popularity: popularityFromSitelinks(record.sitelinks),
    editorialPriority: record.sitelinks >= 60 ? 1 : record.sitelinks >= 20 ? 2 : 3,
    religious: record.religious || undefined,
    experienceRole: record.kind === "city" ? "destination" : "attraction",
    sourceReliability: "open-data",
    facts: {
      wikidataId: record.wikidataId,
      wikipediaUrl: record.wikipediaUrl,
      adminArea: record.region,
      retrievedAt,
      coordinates,
    },
    media: [],
  };
}

function capitalise(text: string): string {
  const trimmed = text.trim();
  return trimmed ? trimmed[0].toUpperCase() + trimmed.slice(1) : trimmed;
}

/** Diagonal of the box around the records, in km: the scale of the country's footprint. */
export function footprintKm(records: { lat: number; lng: number }[]): number {
  if (records.length < 2) return 0;
  const lats = records.map((r) => r.lat);
  const lngs = records.map((r) => r.lng);
  return haversineKm({ lat: Math.min(...lats), lng: Math.min(...lngs) }, { lat: Math.max(...lats), lng: Math.max(...lngs) });
}

/**
 * Infers which travel archetypes apply from what the data shows, not from a country list:
 * how many towns and cities, how many mountains, lakes, beaches and islands, and how far apart places are.
 * Thresholds are coarse on purpose. Each archetype is a suggestion the planner weighs, not a rule.
 */
export function inferArchetypes(records: DiscoveredRecord[]): TravelArchetype[] {
  const count = (fn: (r: DiscoveredRecord) => boolean) => records.filter(fn).length;
  const cities = count((r) => r.kind === "city");
  const museumsAndLandmarks = count((r) => r.category === "museum" || r.category === "landmark");
  const mountains = count((r) => r.category === "mountain");
  const waterside = count((r) => r.category === "lake" || r.category === "beach");
  const islands = count((r) => r.island === true);
  const footprint = footprintKm(records);

  const found = new Set<TravelArchetype>();
  if (cities >= 3 || museumsAndLandmarks >= 5) found.add("urban-cultural");
  // An absolute count, not a share: per-category caps in the snapshot would make a share depend on the cap.
  if (mountains >= 5) found.add("alpine");
  if (waterside >= 3) found.add("coastal");
  if (islands >= 2) found.add("island");
  if (footprint >= 900) found.add("large-multi-region");
  if (footprint >= 1500) found.add("long-distance");
  if (footprint > 0 && footprint <= 600 && cities >= 3) found.add("compact-rail");
  return [...found].sort();
}
