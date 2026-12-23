/**
 * Builds a discovered-destination snapshot for a country ATLAS has no curated catalogue for.
 *
 *   npx tsx scripts/discover-destination.ts JP
 *
 * Queries Wikidata (CC0) for notable places in the country, keeps the best-attested items per type, and
 * writes src/data/discovered/<code>.generated.json plus the registry src/data/discovered/index.ts.
 * Requires network access. Planning reads the committed snapshot, so tests never call Wikidata.
 */
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { LngLat } from "../src/types/domain";
import { DISCOVERY_TYPES, dedupeRecords, discoveryTypeOf, footprintKm, inferArchetypes, type DiscoveredRecord, type DiscoveredSnapshot } from "../src/features/destinations/discovery";


const ENDPOINT = "https://query.wikidata.org/sparql";
const CONTACT = process.env.WIKIMEDIA_CONTACT ?? "https://github.com/atlas-travel";
const OUT_DIR = path.join(process.cwd(), "src/data/discovered");
/** Per-type caps keep one large country from drowning the rest: cities first, then each attraction type. */
const CAP = { city: 45, attraction: 12 };
const MIN_SITELINKS = 8;

type Row = Record<string, { value: string } | undefined>;

async function sparql(query: string): Promise<Row[]> {
  const res = await fetch(`${ENDPOINT}?query=${encodeURIComponent(query)}`, {
    headers: { Accept: "application/sparql-results+json", "User-Agent": `ATLAS-discovery/1.0 (${CONTACT})` },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Wikidata returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = (await res.json()) as { results: { bindings: Row[] } };
  return json.results.bindings;
}

/** A label that is still a Wikidata ID (Q123) is no name: leave the region unset rather than show it. */
const adminName = (label: string | undefined) => (label && !/^Q\d+$/.test(label) ? label : undefined);

const qidOf = (uri: string | undefined) => uri?.split("/").pop() ?? "";

function parsePoint(wkt: string): LngLat | null {
  const match = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(wkt);
  if (!match) return null;
  return { lng: Number(match[1]), lat: Number(match[2]) };
}

async function countryFacts(code: string) {
  const rows = await sparql(`
    SELECT ?country ?countryLabel ?currencyCode WHERE {
      ?country wdt:P297 "${code}" .
      OPTIONAL { ?country wdt:P38 ?currency . ?currency wdt:P498 ?currencyCode . }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    } LIMIT 1`);
  const row = rows[0];
  if (!row) throw new Error(`Wikidata has no country with ISO code ${code}.`);
  return {
    qid: qidOf(row.country?.value),
    name: row.countryLabel?.value ?? code,
    currency: row.currencyCode?.value ?? "EUR",
  };
}

/** One query per type: a single query across every type exceeds Wikidata's time limit for large countries. */
async function candidates(countryQid: string): Promise<DiscoveredRecord[]> {
  const rows: Row[] = [];
  for (const type of DISCOVERY_TYPES) {
    const typeRows = await sparql(`
      SELECT ?item ?itemLabel ?itemDescription ?coord ?sitelinks ?type ?adminLabel ?article WHERE {
        ?item wdt:P17 wd:${countryQid} ;
              wdt:P625 ?coord ;
              wdt:P31/wdt:P279* wd:${type.qid} ;
              wikibase:sitelinks ?sitelinks .
        BIND(wd:${type.qid} AS ?type)
        FILTER(?sitelinks >= ${MIN_SITELINKS})
        OPTIONAL { ?item wdt:P131 ?admin . }
        OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
      }
      ORDER BY DESC(?sitelinks)
      LIMIT ${type.kind === "city" ? 150 : 60}`);
    rows.push(...typeRows);
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  const byItem = new Map<string, { record: DiscoveredRecord; typeIndex: number }>();
  for (const row of rows) {
    const qid = qidOf(row.item?.value);
    const label = row.itemLabel?.value;
    const point = row.coord ? parsePoint(row.coord.value) : null;
    const type = discoveryTypeOf(qidOf(row.type?.value));
    // The country itself is often tagged as a tourist attraction too; it is not a place inside it.
    if (!qid || !label || label === qid || !point || !type || qid === countryQid) continue;
    const typeIndex = DISCOVERY_TYPES.indexOf(type);
    const existing = byItem.get(qid);
    if (existing && existing.typeIndex <= typeIndex) {
      if (!existing.record.region && adminName(row.adminLabel?.value)) existing.record.region = adminName(row.adminLabel?.value);
      continue;
    }
    byItem.set(qid, {
      typeIndex,
      record: {
        wikidataId: qid,
        label,
        description: row.itemDescription?.value,
        lat: point.lat,
        lng: point.lng,
        kind: type.kind,
        category: type.category,
        settlementType: type.settlementType,
        island: type.island,
        religious: type.religious,
        sitelinks: Number(row.sitelinks?.value ?? 0),
        region: adminName(row.adminLabel?.value),
        wikipediaUrl: row.article?.value,
      },
    });
  }
  return [...byItem.values()].map((entry) => entry.record);
}

/** Best-attested items first, capped per kind and per attraction category. */
function capped(records: DiscoveredRecord[]): DiscoveredRecord[] {
  const sorted = [...records].sort((a, b) => b.sitelinks - a.sitelinks || a.wikidataId.localeCompare(b.wikidataId));
  const used = new Map<string, number>();
  const out: DiscoveredRecord[] = [];
  for (const record of sorted) {
    const key = record.kind === "city" ? "city" : record.category;
    const limit = record.kind === "city" ? CAP.city : CAP.attraction;
    const n = used.get(key) ?? 0;
    if (n >= limit) continue;
    used.set(key, n + 1);
    out.push(record);
  }
  return out;
}

async function registerSnapshots() {
  const files = (await readdir(OUT_DIR)).filter((f) => f.endsWith(".generated.json")).sort();
  const imports = files.map((file, i) => `import snapshot${i} from "./${file}";`).join("\n");
  const list = files.map((_, i) => `snapshot${i}`).join(", ");
  const body = `/* Generated by scripts/discover-destination.ts. Do not edit by hand. */
${imports}

export const discoveredSnapshots = [${list}] as unknown as import("@/features/destinations/discovery").DiscoveredSnapshot[];
`;
  await writeFile(path.join(OUT_DIR, "index.ts"), body);
}

async function main() {
  const code = process.argv[2]?.toUpperCase();
  if (!code || !/^[A-Z]{2}$/.test(code)) throw new Error("Usage: npx tsx scripts/discover-destination.ts <ISO-3166 alpha-2 code>");

  console.log(`Looking up ${code} on Wikidata…`);
  const country = await countryFacts(code);
  const found = await candidates(country.qid);
  const places = dedupeRecords(capped(found)).sort((a, b) => a.wikidataId.localeCompare(b.wikidataId));
  if (!places.length) throw new Error(`No notable places found for ${code}. Nothing was written.`);

  const lat = places.reduce((s, p) => s + p.lat, 0) / places.length;
  const lng = places.reduce((s, p) => s + p.lng, 0) / places.length;
  const snapshot: DiscoveredSnapshot = {
    country: {
      code,
      name: country.name,
      currency: country.currency,
      center: { lat, lng },
      // Padded bounding box of the discovered places. Approximate: Wikidata gives no country outline here.
      bbox: [
        Math.min(...places.map((p) => p.lng)) - 0.5,
        Math.min(...places.map((p) => p.lat)) - 0.5,
        Math.max(...places.map((p) => p.lng)) + 0.5,
        Math.max(...places.map((p) => p.lat)) + 0.5,
      ],
    },
    retrievedAt: new Date().toISOString().slice(0, 10),
    source: `Wikidata (CC0), ${country.qid}: items with a country and coordinates, at least ${MIN_SITELINKS} Wikipedia articles`,
    archetypes: inferArchetypes(places),
    places,
  };

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(path.join(OUT_DIR, `${code.toLowerCase()}.generated.json`), `${JSON.stringify(snapshot, null, 2)}\n`);
  await registerSnapshots();
  console.log(
    `${country.name}: ${places.length} places (${places.filter((p) => p.kind === "city").length} towns and cities), ` +
      `footprint ${Math.round(footprintKm(places))} km, archetypes: ${snapshot.archetypes.join(", ") || "none"}.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
