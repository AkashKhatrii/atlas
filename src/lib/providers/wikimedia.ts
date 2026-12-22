import type { LngLat, MediaAsset, PlaceFacts } from "../../types/domain";

/** Wikipedia, Wikidata and Commons lookups. Shared by the import scripts and the live open-data search. */

/** Wikimedia gives clients that name a contact (email or URL) far higher rate limits. */
const contact = process.env.WIKIMEDIA_CONTACT?.trim();
const UA = `ATLAS/0.1 (travel planner; open-data place lookups${contact ? `; ${contact}` : ""})`;

/**
 * Optional spacing between requests, for batch jobs. Wikimedia allows clients
 * whose User-Agent carries no contact details about 10 requests a minute.
 */
const minIntervalMs = () => Number(process.env.WIKIMEDIA_MIN_INTERVAL_MS ?? 0);
let nextSlot = 0;

async function throttle() {
  const interval = minIntervalMs();
  if (!interval) return;
  const now = Date.now();
  const wait = nextSlot - now;
  nextSlot = Math.max(now, nextSlot) + interval;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

async function getJson<T>(url: string, attempt = 0): Promise<T> {
  await throttle();
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 429 && attempt < Number(process.env.WIKIMEDIA_MAX_RETRIES ?? 2)) {
    // Batch jobs honour Retry-After; interactive lookups keep short waits.
    const advised = Number(res.headers.get("retry-after")) * 1000;
    await new Promise((r) => setTimeout(r, minIntervalMs() && advised > 0 ? advised : 2000 * (attempt + 1)));
    return getJson<T>(url, attempt + 1);
  }
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return (await res.json()) as T;
}

const qs = (params: Record<string, string | number>) =>
  new URLSearchParams(
    Object.entries({ format: "json", formatversion: 2, origin: "*", ...params }).map(([k, v]) => [k, String(v)]),
  ).toString();

interface WikipediaPage {
  title: string;
  missing?: boolean;
  extract?: string;
  description?: string;
  pageprops?: { wikibase_item?: string; page_image_free?: string };
}

export interface WikipediaHit {
  title: string;
  wikidataId: string;
  description?: string;
  coordinates: LngLat;
  thumbUrl?: string;
}

/** Full-text Wikipedia search, keeping only articles with primary coordinates (i.e. places). */
export async function searchWikipedia(q: string, limit = 8): Promise<WikipediaHit[]> {
  const data = await getJson<{
    query?: {
      pages: (WikipediaPage & {
        index: number;
        coordinates?: { lat: number; lon: number }[];
        thumbnail?: { source: string };
      })[];
    };
  }>(
    `https://en.wikipedia.org/w/api.php?${qs({
      action: "query",
      generator: "search",
      gsrsearch: q,
      gsrnamespace: 0,
      gsrlimit: Math.min(limit * 3, 30),
      prop: "coordinates|description|pageprops|pageimages",
      coprimary: "primary",
      colimit: "max",
      ppprop: "wikibase_item",
      piprop: "thumbnail",
      pithumbsize: 320,
      pilicense: "free",
    })}`,
  );
  return (data.query?.pages ?? [])
    .filter((p) => p.coordinates?.[0] && p.pageprops?.wikibase_item)
    .sort((a, b) => a.index - b.index)
    .slice(0, limit)
    .map((p) => ({
      title: p.title,
      wikidataId: p.pageprops!.wikibase_item!,
      description: p.description,
      coordinates: { lat: round(p.coordinates![0].lat, 5), lng: round(p.coordinates![0].lon, 5) },
      thumbUrl: p.thumbnail?.source,
    }));
}

const cleanExtract = (extract?: string) =>
  extract
    ?.replace(/\s*\([^()]*pronunciation[^()]*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();

const articleUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

export async function fetchWikipedia(title: string) {
  const data = await getJson<{ query: { pages: WikipediaPage[] } }>(
    `https://en.wikipedia.org/w/api.php?${qs({
      action: "query",
      prop: "pageprops|extracts|description",
      exintro: 1,
      explaintext: 1,
      exsentences: 3,
      redirects: 1,
      titles: title,
    })}`,
  );
  const page = data.query.pages[0];
  if (!page || page.missing || !page.pageprops?.wikibase_item) {
    throw new Error(`No Wikipedia page / Wikidata item for "${title}"`);
  }
  return {
    title: page.title,
    wikidataId: page.pageprops.wikibase_item,
    description: page.description,
    extract: cleanExtract(page.extract),
    leadImage: page.pageprops.page_image_free,
    url: articleUrl(page.title),
  };
}

interface Claim {
  mainsnak: { datavalue?: { value: unknown } };
  rank: "preferred" | "normal" | "deprecated";
  qualifiers?: Record<string, { datavalue?: { value: unknown } }[]>;
}

/** The item exists but isn't a mappable place (or doesn't exist at all). */
export class NotAPlaceError extends Error {}

interface Entity {
  missing?: string;
  claims?: Record<string, Claim[]>;
  labels?: Record<string, { value: string }>;
  descriptions?: Record<string, { value: string }>;
  sitelinks?: Record<string, { title: string }>;
}

export async function fetchWikidataFacts(qid: string) {
  const data = await getJson<{ entities: Record<string, Entity> }>(
    `https://www.wikidata.org/w/api.php?${qs({
      action: "wbgetentities",
      ids: qid,
      props: "claims|labels|descriptions|sitelinks",
      languages: "en",
      sitefilter: "enwiki",
    })}`,
  );
  return parseEntity(qid, data.entities[qid]);
}

function parseEntity(qid: string, entity: Entity | undefined) {
  if (!entity || entity.missing !== undefined) throw new NotAPlaceError(`Wikidata ${qid} does not exist`);
  const claims = entity.claims ?? {};
  const best = (pid: string) => {
    const list = (claims[pid] ?? []).filter((c) => c.rank !== "deprecated" && c.mainsnak.datavalue);
    return list.find((c) => c.rank === "preferred") ?? list[0];
  };

  const coord = best("P625")?.mainsnak.datavalue?.value as { latitude: number; longitude: number } | undefined;
  if (!coord) throw new NotAPlaceError(`Wikidata ${qid} has no coordinates (P625)`);

  const elevation = best("P2044")?.mainsnak.datavalue?.value as { amount: string } | undefined;

  // Latest population by point-in-time qualifier (P585).
  let population: number | undefined;
  let populationYear: number | undefined;
  for (const c of claims.P1082 ?? []) {
    if (c.rank === "deprecated") continue;
    const amount = Number((c.mainsnak.datavalue?.value as { amount: string } | undefined)?.amount);
    const time = (c.qualifiers?.P585?.[0]?.datavalue?.value as { time: string } | undefined)?.time;
    const year = time ? Number(time.slice(1, 5)) : 0;
    if (Number.isFinite(amount) && (populationYear === undefined || year > populationYear)) {
      population = amount;
      populationYear = year || undefined;
    }
  }

  const images = (claims.P18 ?? []).map((c) => String(c.mainsnak.datavalue?.value));
  const country = best("P17")?.mainsnak.datavalue?.value as { id: string } | undefined;

  return {
    label: entity.labels?.en?.value,
    description: entity.descriptions?.en?.value,
    wikipediaTitle: entity.sitelinks?.enwiki?.title,
    countryQid: country?.id,
    coordinates: { lat: round(coord.latitude, 5), lng: round(coord.longitude, 5) },
    elevationM: elevation ? Math.round(Number(elevation.amount)) : undefined,
    population,
    populationYear,
    images,
  };
}

/** ISO 3166-1 alpha-2 code (P297) of a Wikidata country item. */
export async function fetchCountryCode(countryQid: string): Promise<string | undefined> {
  const data = await getJson<{ entities: Record<string, Entity> }>(
    `https://www.wikidata.org/w/api.php?${qs({ action: "wbgetentities", ids: countryQid, props: "claims" })}`,
  );
  const code = data.entities[countryQid]?.claims?.P297?.find((c) => c.rank !== "deprecated")?.mainsnak.datavalue?.value;
  return typeof code === "string" ? code.toUpperCase() : undefined;
}

/** Files on Commons whose structured data says they depict `qid`. */
export async function searchDepicting(qid: string, limit = 8): Promise<string[]> {
  const data = await getJson<{ query?: { search: { title: string }[] } }>(
    `https://commons.wikimedia.org/w/api.php?${qs({
      action: "query",
      list: "search",
      srnamespace: 6,
      srlimit: limit,
      srsearch: `haswbstatement:P180=${qid} filetype:bitmap`,
    })}`,
  );
  return (data.query?.search ?? []).map((s) => s.title.replace(/^File:/, ""));
}

interface ImageInfo {
  url: string;
  thumburl: string;
  thumbwidth: number;
  thumbheight: number;
  width: number;
  height: number;
  descriptionurl: string;
  extmetadata?: Record<string, { value: string } | undefined>;
}

const stripHtml = (s: string) =>
  s
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const BLOCKED = /(map|karte|logo|flag|coat_of_arms|wappen|locator|relief|diagram|panorama_label|icon|signet|plan_)/i;

async function imageInfo(files: string[], width: number) {
  const map = new Map<string, ImageInfo>();
  let cont: Record<string, string> = {};
  do {
    const data = await getJson<{
      continue?: Record<string, string>;
      query?: { pages: { title: string; missing?: boolean; imageinfo?: ImageInfo[] }[] };
    }>(
      `https://commons.wikimedia.org/w/api.php?${qs({
        action: "query",
        prop: "imageinfo",
        iiprop: "url|size|extmetadata",
        iiurlwidth: width,
        titles: files.map((f) => `File:${f}`).join("|"),
        ...cont,
      })}`,
    );
    for (const p of data.query?.pages ?? []) {
      if (p.imageinfo?.[0]) map.set(p.title.replace(/^File:/, "").replace(/_/g, " "), p.imageinfo[0]);
    }
    cont = data.continue ?? {};
  } while (Object.keys(cont).length);
  return map;
}

const mediaCandidates = (files: string[]) =>
  [...new Set(files.map((f) => f.replace(/_/g, " ")))].filter((f) => /\.(jpe?g|png|webp)$/i.test(f) && !BLOCKED.test(f));

export async function fetchMedia(files: string[], max = 4): Promise<MediaAsset[]> {
  const unique = mediaCandidates(files);
  if (unique.length === 0) return [];
  const [large, small] = await Promise.all([imageInfo(unique, 1280), imageInfo(unique, 500)]);
  return selectMedia(unique, large, small, max);
}

function selectMedia(unique: string[], large: Map<string, ImageInfo>, small: Map<string, ImageInfo>, max: number): MediaAsset[] {
  const assets: MediaAsset[] = [];
  for (const file of unique) {
    const info = large.get(file);
    const thumb = small.get(file);
    if (!info || !thumb) continue;
    const meta = info.extmetadata ?? {};
    const license = meta.LicenseShortName?.value;
    // Commons only hosts freely licensed media, but skip anything without license metadata.
    if (!license || /fair use|non-free/i.test(license)) continue;
    if (info.width < 900) continue;
    assets.push({
      url: info.thumburl.split("?")[0],
      thumbUrl: thumb.thumburl.split("?")[0],
      width: info.thumbwidth,
      height: info.thumbheight,
      title: stripHtml(meta.ObjectName?.value ?? file.replace(/\.[a-z]+$/i, "")),
      author: stripHtml(meta.Artist?.value ?? "Unknown author").slice(0, 120),
      license,
      licenseUrl: meta.LicenseUrl?.value,
      sourceUrl: info.descriptionurl,
    });
    if (assets.length >= max) break;
  }
  // Prefer a landscape hero image.
  const heroIndex = assets.findIndex((a) => a.width / a.height >= 1.2);
  if (heroIndex > 0) assets.unshift(...assets.splice(heroIndex, 1));
  return assets;
}

export async function fetchPlace(wikiTitle: string, exclude?: RegExp): Promise<{ facts: PlaceFacts; media: MediaAsset[] }> {
  const wiki = await fetchWikipedia(wikiTitle);
  const wd = await fetchWikidataFacts(wiki.wikidataId);
  const depicting = await searchDepicting(wiki.wikidataId).catch(() => []);
  const candidates = [...(wiki.leadImage ? [wiki.leadImage] : []), ...wd.images, ...depicting].filter(
    (f) => !exclude || !exclude.test(f.replace(/_/g, " ")),
  );
  const media = await fetchMedia(candidates);
  return {
    facts: {
      wikidataId: wiki.wikidataId,
      wikipediaUrl: wiki.url,
      wikipediaExtract: wiki.extract,
      elevationM: wd.elevationM,
      population: wd.population,
      populationYear: wd.populationYear,
      coordinates: wd.coordinates,
    },
    media,
  };
}

export type PlaceResult = { facts: PlaceFacts; media: MediaAsset[] } | { error: string };

const chunk = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * Same result as `fetchPlace` for many articles, with batched requests: 20 Wikipedia articles,
 * 50 Wikidata items or 50 Commons files per call. Only the Commons "depicts" search is per place,
 * and only for places without enough photos otherwise. Keyed by the caller's key.
 */
export async function fetchPlaces(
  items: { key: string; wikiTitle: string; exclude?: RegExp }[],
  onProgress?: (message: string) => void,
): Promise<Map<string, PlaceResult>> {
  const results = new Map<string, PlaceResult>();

  // 1. Wikipedia: resolve titles (normalisation and redirects) to articles and Wikidata items.
  const articles = new Map<string, { title: string; wikidataId: string; extract?: string; leadImage?: string }>();
  for (const group of chunk([...new Set(items.map((i) => i.wikiTitle))], 20)) {
    const pages = new Map<string, WikipediaPage>();
    const renamed = new Map<string, string>();
    let cont: Record<string, string> = {};
    do {
      const data = await getJson<{
        continue?: Record<string, string>;
        query: { pages: WikipediaPage[]; normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[] };
      }>(
        `https://en.wikipedia.org/w/api.php?${qs({
          action: "query",
          prop: "pageprops|extracts",
          exintro: 1,
          explaintext: 1,
          exsentences: 3,
          exlimit: 20,
          redirects: 1,
          titles: group.join("|"),
          ...cont,
        })}`,
      );
      for (const r of [...(data.query.normalized ?? []), ...(data.query.redirects ?? [])]) renamed.set(r.from, r.to);
      for (const p of data.query.pages) {
        const prev = pages.get(p.title);
        pages.set(p.title, { ...prev, ...p, extract: p.extract ?? prev?.extract, pageprops: p.pageprops ?? prev?.pageprops });
      }
      cont = data.continue ?? {};
    } while (Object.keys(cont).length);
    for (const asked of group) {
      let title = asked;
      for (let hops = 0; renamed.has(title) && hops < 3; hops++) title = renamed.get(title)!;
      const page = pages.get(title);
      if (page && !page.missing && page.pageprops?.wikibase_item) {
        articles.set(asked, {
          title: page.title,
          wikidataId: page.pageprops.wikibase_item,
          extract: cleanExtract(page.extract),
          leadImage: page.pageprops.page_image_free,
        });
      }
    }
    onProgress?.(`Wikipedia: ${articles.size} articles resolved`);
  }

  // 2. Wikidata: facts and images for every item.
  const facts = new Map<string, ReturnType<typeof parseEntity> | Error>();
  const qids = [...new Set([...articles.values()].map((a) => a.wikidataId))];
  for (const group of chunk(qids, 50)) {
    const data = await getJson<{ entities: Record<string, Entity> }>(
      `https://www.wikidata.org/w/api.php?${qs({
        action: "wbgetentities",
        ids: group.join("|"),
        props: "claims|labels|descriptions|sitelinks",
        languages: "en",
        sitefilter: "enwiki",
      })}`,
    );
    for (const qid of group) {
      try {
        facts.set(qid, parseEntity(qid, data.entities[qid]));
      } catch (e) {
        facts.set(qid, e as Error);
      }
    }
    onProgress?.(`Wikidata: ${facts.size}/${qids.length} items`);
  }

  // 3. Photo candidates; search Commons "depicts" only where the article and item offer too few.
  const candidates = new Map<string, string[]>();
  for (const item of items) {
    const article = articles.get(item.wikiTitle);
    const wd = article && facts.get(article.wikidataId);
    if (!article || !wd || wd instanceof Error) continue;
    let files = [...(article.leadImage ? [article.leadImage] : []), ...wd.images];
    if (mediaCandidates(files).length < 4) files = [...files, ...(await searchDepicting(article.wikidataId).catch(() => []))];
    candidates.set(item.key, mediaCandidates(files.filter((f) => !item.exclude || !item.exclude.test(f.replace(/_/g, " ")))));
  }
  onProgress?.(`Commons: candidates for ${candidates.size} places`);

  // 4. Commons image details, 50 files per call, at both sizes.
  const allFiles = [...new Set([...candidates.values()].flat())];
  const large = new Map<string, ImageInfo>();
  const small = new Map<string, ImageInfo>();
  for (const group of chunk(allFiles, 50)) {
    for (const [k, v] of await imageInfo(group, 1280)) large.set(k, v);
    for (const [k, v] of await imageInfo(group, 500)) small.set(k, v);
  }
  onProgress?.(`Commons: details for ${large.size}/${allFiles.length} files`);

  for (const item of items) {
    const article = articles.get(item.wikiTitle);
    if (!article) {
      results.set(item.key, { error: `No Wikipedia page / Wikidata item for "${item.wikiTitle}"` });
      continue;
    }
    const wd = facts.get(article.wikidataId);
    if (!wd || wd instanceof Error) {
      results.set(item.key, { error: wd?.message ?? `Wikidata ${article.wikidataId} not returned` });
      continue;
    }
    results.set(item.key, {
      facts: {
        wikidataId: article.wikidataId,
        wikipediaUrl: articleUrl(article.title),
        wikipediaExtract: article.extract,
        elevationM: wd.elevationM,
        population: wd.population,
        populationYear: wd.populationYear,
        coordinates: wd.coordinates,
      },
      media: selectMedia(candidates.get(item.key) ?? [], large, small, 4),
    });
  }
  return results;
}

function round(n: number, d: number) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
