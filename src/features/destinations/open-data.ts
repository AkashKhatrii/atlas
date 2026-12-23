import "server-only";
import { getPlace } from "@/features/destinations/catalog";
import { haversineKm } from "@/lib/geo";
import {
  fetchCountryCode,
  fetchMedia,
  fetchWikidataFacts,
  fetchWikipedia,
  NotAPlaceError,
  searchWikipedia,
} from "@/lib/providers/wikimedia";
import type { Category, Place, PlaceKind, SettlementType } from "@/types/domain";
import { isOpenDataSlug, openDataSlug, toSummary, type PlaceDetail, type PlaceSummary } from "./summary";

/**
 * Places ATLAS hasn't curated, looked up live from Wikipedia and Wikidata.
 * Only published facts are used (name, coordinates, description, extract, freely licensed photos);
 * editorial fields such as visit duration, season, tips and prices are left empty.
 */

const RULES: [RegExp, Category, PlaceKind][] = [
  [/\b(lake|reservoir|lagoon|loch|tarn)\b/i, "lake", "attraction"],
  [/\b(mountain|peak|summit|volcano|massif|mount|hill|mountain pass|ski resort|ski area)\b/i, "mountain", "attraction"],
  [/\b(museum|gallery)\b/i, "museum", "attraction"],
  [/\b(viewpoint|lookout|observation (deck|tower))\b/i, "viewpoint", "attraction"],
  [/\b(beach|island|islet|atoll|archipelago)\b/i, "beach", "attraction"],
  [
    /\b(national park|nature reserve|park|forest|waterfalls?|falls|glacier|valley|gorge|canyon|cave|desert|river|bay|fjord|coast|garden)\b/i,
    "nature",
    "attraction",
  ],
  [
    /\b(city|town|village|capital|municipality|commune|comune|metropolis|borough|hamlet|settlement|resort town|community|census-designated place|suburb|neighbou?rhood|quarter)\b/i,
    "city",
    "destination",
  ],
];

/** Picks the category whose keyword appears first in the description ("village on Lake Geneva" is a village). */
export function classify(description: string | undefined): { kind: PlaceKind; category: Category; settlementType?: SettlementType } {
  let best: { index: number; category: Category; kind: PlaceKind } | null = null;
  for (const [re, category, kind] of RULES) {
    const m = description?.match(re);
    if (m?.index !== undefined && (!best || m.index < best.index)) best = { index: m.index, category, kind };
  }
  if (!best) return { kind: "attraction", category: "landmark" };
  const settlement = description?.match(/\b(village|town|city|capital)\b/i)?.[1].toLowerCase();
  return {
    kind: best.kind,
    category: best.category,
    settlementType:
      best.category === "city" && settlement ? (settlement === "capital" ? "city" : (settlement as SettlementType)) : undefined,
  };
}

/** Articles with coordinates that aren't places to visit: events, overviews, administrative areas. */
const NOT_A_DESTINATION =
  /\b(attack|massacre|battle|siege|earthquake|disaster|election|murder|shooting|bombing|accident|crash|riot|incident|landslides?|flood|tsunami|eruption of|festival|historical region|country in)\b|^\d{3,4}[–-]\d{3,4} country/i;
const OVERVIEW_TITLE = /^(timeline|list|history|geography|tourism|culture|economy|transport|demographics) (of|in) /i;
const ADMIN_AREA = /^(country|canton|prefecture|province|county|district|region|state|oblast|department|governorate|administrative)\b/i;

export function isVisitable(title: string, description: string | undefined) {
  if (OVERVIEW_TITLE.test(title)) return false;
  if (!description) return true;
  return !NOT_A_DESTINATION.test(description) && !ADMIN_AREA.test(description);
}

const sentence = (s: string | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

// Small TTL cache with in-flight de-duplication, so repeated views don't re-hit Wikimedia.
const MAX_ENTRIES = 400;
const cache = new Map<string, { expires: number; value: Promise<unknown> }>();
function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { expires: Date.now() + ttlMs, value });
  value.catch(() => cache.delete(key));
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  return value;
}

export async function searchOpenData(q: string, limit: number, exclude: Set<string>): Promise<PlaceSummary[]> {
  // Cache the raw hits and apply the exclusions per call: the exclusion set differs between callers.
  const hits = await cached(`search:${q.toLowerCase()}`, 60 * 60_000, () => searchWikipedia(q, Math.max(limit, 10) + 20));
  return hits
    .filter((h) => !exclude.has(h.wikidataId) && isVisitable(h.title, h.description))
    .slice(0, limit)
    .map((h) => {
      const c = classify(h.description);
      return {
        slug: openDataSlug(h.wikidataId),
        name: h.title,
        kind: c.kind,
        category: c.category,
        settlementType: c.settlementType,
        countryCode: "",
        region: sentence(h.description),
        coordinates: h.coordinates,
        popularity: 0,
        editorialPriority: 3,
        minZoom: 0,
        thumbUrl: h.thumbUrl,
        summary: sentence(h.description),
        openData: true,
      } satisfies PlaceSummary;
    });
}

/** Builds a place from Wikidata (+ Wikipedia). Returns null when the item doesn't exist or has no coordinates. */
export function openDataPlace(slug: string): Promise<Place | null> {
  if (!isOpenDataSlug(slug)) return Promise.resolve(null);
  return cached(`place:${slug}`, 24 * 60 * 60_000, async () => {
    const qid = slug.slice(3).toUpperCase();
    let wd: Awaited<ReturnType<typeof fetchWikidataFacts>>;
    try {
      wd = await fetchWikidataFacts(qid);
    } catch (e) {
      if (e instanceof NotAPlaceError) return null;
      throw e;
    }
    const [wiki, countryCode] = await Promise.all([
      wd.wikipediaTitle
        ? fetchWikipedia(wd.wikipediaTitle).catch((e) => {
            console.warn(`[open-data] Wikipedia lookup failed for ${qid}:`, (e as Error).message);
            return null;
          })
        : null,
      wd.countryQid ? fetchCountryCode(wd.countryQid).catch(() => undefined) : undefined,
    ]);
    const media = await fetchMedia([...(wiki?.leadImage ? [wiki.leadImage] : []), ...wd.images], 4).catch((e) => {
      console.warn(`[open-data] Commons lookup failed for ${qid}:`, (e as Error).message);
      return [];
    });
    const description = wd.description ?? wiki?.description;
    const c = classify(description);
    return {
      id: slug,
      slug,
      name: wd.label ?? wiki?.title ?? qid,
      kind: c.kind,
      category: c.category,
      settlementType: c.settlementType,
      countryCode: countryCode ?? "",
      region: sentence(description),
      coordinates: wd.coordinates,
      summary: wiki?.extract ?? sentence(description),
      highlights: [],
      gettingThere: [],
      tips: [],
      admission: [],
      popularity: 0,
      editorialPriority: 3,
      facts: {
        wikidataId: qid,
        wikipediaUrl: wiki?.url,
        wikipediaExtract: wiki?.extract,
        elevationM: wd.elevationM,
        population: wd.population,
        populationYear: wd.populationYear,
        coordinates: wd.coordinates,
      },
      media,
      openData: true,
    } satisfies Place;
  });
}

/** Detail for an open-data place, with curated places nearby so people can connect it to the catalogue. */
export async function openDataDetail(slug: string, curated: Place[]): Promise<PlaceDetail | null> {
  const place = await openDataPlace(slug);
  if (!place) return null;
  const nearby = curated
    .map((p) => ({ p, d: haversineKm(place.coordinates, p.coordinates) }))
    .filter((x) => x.d <= 80)
    .sort((a, b) => a.d - b.d)
    .slice(0, 6)
    .map(({ p, d }) => ({ ...toSummary(p), distanceKm: Math.round(d * 10) / 10 }));
  return { place, parent: null, children: [], nearby };
}

/** Any place a trip can contain: curated first, then open data. */
export async function resolvePlace(slug: string): Promise<Place | undefined> {
  return getPlace(slug) ?? (isOpenDataSlug(slug) ? ((await openDataPlace(slug)) ?? undefined) : undefined);
}
