import generatedPlaces from "@/data/generated/places.generated.json";
import generatedCountries from "@/data/generated/countries.generated.json";
import generatedHours from "@/data/generated/opening-hours.generated.json";
import { catalogs } from "@/data/catalog";
import { discoveredSnapshots } from "@/data/discovered";
import { dedupeRecords, toDiscoveredPlace } from "./discovery";
import { PLACE_RELATIONS } from "@/data/catalog/relationships";
import { countryFrame, haversineKm, zoomToFit, type BBox } from "@/lib/geo";
import type { RecordedHours } from "@/lib/opening-hours";
import { normalize } from "@/lib/utils";
import type { Category, Country, MediaAsset, Place, PlaceFacts } from "@/types/domain";

/**
 * Static catalogue: curated editorial content merged with facts and media
 * imported from Wikidata / Wikimedia Commons. This is the default data source
 * and the source of the Supabase seed (see scripts/generate-seed.ts).
 */
const generated = generatedPlaces as Record<string, { facts: PlaceFacts; media: MediaAsset[] }>;
const openingHours = generatedHours as unknown as Record<string, RecordedHours>;

const COUNTRY_CURRENCY: Record<string, string> = {
  CH: "CHF",
  GB: "GBP",
  NO: "NOK",
  SE: "SEK",
  DK: "DKK",
  PL: "PLN",
  CZ: "CZK",
  HU: "HUF",
  RO: "RON",
  BG: "BGN",
  IS: "ISK",
  TR: "TRY",
  UA: "UAH",
  RS: "RSD",
  BA: "BAM",
  MK: "MKD",
  AL: "ALL",
  MD: "MDL",
  BY: "BYN",
  GE: "GEL",
  AM: "AMD",
  AZ: "AZN",
  LI: "CHF",
  TH: "THB",
  AE: "AED",
  SC: "SCR",
  LK: "LKR",
  MU: "MUR",
  MV: "MVR",
};

function buildPlaces(): Place[] {
  const places: Place[] = [];
  for (const [countryCode, { entries }] of Object.entries(catalogs)) {
    for (const entry of entries) {
      const gen = generated[entry.slug];
      if (!gen) {
        // Fail loudly in development: a curated entry without imported facts has no verified coordinates.
        console.warn(`[catalog] ${entry.slug} has no imported facts — run \`npm run data:import\`.`);
        continue;
      }
      const { wikiTitle: _wikiTitle, ...editorial } = entry;
      places.push({
        ...editorial,
        ...PLACE_RELATIONS[entry.slug],
        id: entry.slug,
        countryCode,
        coordinates: gen.facts.coordinates,
        openingHours: editorial.openingHours ?? openingHours[entry.slug],
        facts: gen.facts,
        media: gen.media,
      });
    }
  }
  return places;
}

/**
 * Discovered snapshots (Wikidata, see scripts/discover-destination.ts) fill in countries that have no curated
 * catalogue. A curated country always wins, so curated editorial data is never mixed with discovered records.
 */
const discoveredOnly = discoveredSnapshots.filter((snapshot) => !catalogs[snapshot.country.code]);

function buildDiscoveredPlaces(): Place[] {
  const places: Place[] = [];
  for (const snapshot of discoveredOnly) {
    const taken = new Set<string>();
    const records = dedupeRecords(snapshot.places);
    for (const record of records) {
      places.push(toDiscoveredPlace(record, snapshot.country.code, snapshot.country.name, taken, snapshot.retrievedAt));
    }
  }
  return places;
}

const PLACES = [...buildPlaces(), ...buildDiscoveredPlaces()];
const BY_SLUG = new Map(PLACES.map((p) => [p.slug, p]));

/** A country is live once it has places; its default zoom frames them (see `countryFrame`). */
const snapshotCountries = new Map(discoveredSnapshots.map((snapshot) => [snapshot.country.code, snapshot.country]));
const staticCountries = generatedCountries as Omit<Country, "slug" | "status" | "zoom">[];
const knownCodes = new Set(staticCountries.map((c) => c.code));
/** Countries in the static outline list keep their outline; discovered countries outside it are added once. */
const COUNTRIES: Country[] = [
  ...staticCountries,
  ...discoveredOnly.filter((snapshot) => !knownCodes.has(snapshot.country.code)).map((snapshot) => ({ ...snapshot.country, code: snapshot.country.code, name: snapshot.country.name })),
].map((c) => {
  const points = PLACES.filter((p) => p.countryCode === c.code).map((p) => p.coordinates);
  return {
    ...c,
    slug: normalize(c.name).replace(/[^a-z0-9]+/g, "-"),
    currency: COUNTRY_CURRENCY[c.code] || snapshotCountries.get(c.code)?.currency || (c as { currency?: string }).currency || "EUR",
    status: points.length ? "live" : "coming-soon",
    zoom: points.length ? zoomToFit(countryFrame(c.bbox as BBox, points)) : 5.5,
  };
});

export function listPlaces(): Place[] {
  return PLACES;
}

export function getPlace(slug: string): Place | undefined {
  return BY_SLUG.get(slug);
}

export function getPlaces(slugs: string[]): Place[] {
  return slugs.map((s) => BY_SLUG.get(s)).filter((p): p is Place => Boolean(p));
}

export function listCountries(): Country[] {
  return COUNTRIES;
}

/** "Switzerland, France and Italy" — the curated countries, for prompts and copy. */
export function liveCountryNames(): string {
  const names = COUNTRIES.filter((c) => c.status === "live").map((c) => c.name);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
}

export function getCountry(code: string): Country | undefined {
  return COUNTRIES.find((c) => c.code === code.toUpperCase());
}

// The helpers below take an optional `source` so other repositories (e.g. Supabase) share the same logic.

export function getChildren(slug: string, source: Place[] = PLACES): Place[] {
  return source.filter((p) => p.parentSlug === slug).sort((a, b) => b.popularity - a.popularity);
}

export function getNearby(slug: string, limit = 6, maxKm = 80, source: Place[] = PLACES): (Place & { distanceKm: number })[] {
  const origin = source.find((p) => p.slug === slug);
  if (!origin) return [];
  return source
    .filter((p) => p.slug !== slug)
    .map((p) => ({ ...p, distanceKm: haversineKm(origin.coordinates, p.coordinates) }))
    .filter((p) => p.distanceKm <= maxKm)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, limit);
}

export interface PlaceQuery {
  q?: string;
  categories?: Category[];
  country?: string;
  kind?: Place["kind"];
  limit?: number;
}

/** Ranked text search across names, regions and highlights. */
const GENERIC_WORDS = new Set(
  "the of near at in on by to and mount mt mountain mountains peak lake lakes see view views viewpoint village town city valley castle museum palace cathedral church basilica abbey gallery park national bridge tower old square gorge island isle beach koh ko".split(
    " ",
  ),
);

function searchWords(term: string) {
  return term.split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !GENERIC_WORDS.has(w));
}

export function searchPlaces({ q, categories, country, kind, limit = 50 }: PlaceQuery, source: Place[] = PLACES): Place[] {
  const term = q ? normalize(q) : "";
  const scored: { place: Place; score: number }[] = [];
  for (const place of source) {
    if (categories?.length && !categories.includes(place.category)) continue;
    if (country && place.countryCode !== country.toUpperCase()) continue;
    if (kind && place.kind !== kind) continue;

    let score = place.popularity / 100;
    if (term) {
      const name = normalize(place.name);
      const local = normalize(place.localName ?? "");
      if (name === term || local === term) score += 10;
      else if (name.startsWith(term) || local.startsWith(term)) score += 6;
      else if (name.includes(term) || local.includes(term)) score += 4;
      else if (normalize(place.region).includes(term)) score += 2;
      else if (place.highlights.some((h) => normalize(h).includes(term)) || normalize(place.summary).includes(term)) score += 1;
      else {
        // Word by word, ignoring generic words: "Mount Rigi" finds Rigi, "Lake Brienz" finds Brienz.
        const words = searchWords(term);
        if (!words.length) continue;
        const names = `${name} ${local}`;
        const inName = words.filter((w) => names.includes(w)).length;
        if (inName === words.length) score += 5;
        else if (inName > 0) score += 2 * (inName / words.length);
        else continue;
      }
    }
    scored.push({ place, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.place);
}
