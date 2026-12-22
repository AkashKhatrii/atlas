/**
 * Imports geographic facts and freely licensed photography for every curated
 * place from Wikipedia, Wikidata and Wikimedia Commons.
 *
 *   npm run data:import              # refresh everything
 *   npm run data:import -- zermatt   # refresh specific slugs
 *   npm run data:import -- --missing # only places not imported yet
 *
 * Requests are batched (see `fetchPlaces`), so a full refresh needs a few dozen
 * requests plus one Commons search per place that lacks photos. Set
 * WIKIMEDIA_CONTACT (an email or URL) for Wikimedia's higher rate limits.
 *
 * Output: src/data/generated/places.generated.json (committed).
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { catalogs } from "../src/data/catalog";
import { fetchPlaces } from "../src/lib/providers/wikimedia";
import type { MediaAsset, PlaceFacts } from "../src/types/domain";

type Generated = Record<string, { facts: PlaceFacts; media: MediaAsset[]; importedAt: string }>;

const OUT = path.join(process.cwd(), "src/data/generated/places.generated.json");

/** Editorial review: Commons "depicts" search occasionally surfaces off-topic files. */
const EXCLUDE: Record<string, RegExp> = {
  "kunsthaus-zurich": /Rijksmuseum|Uhu/i,
  geneva: /Tombe|cimeti/i,
  lugano: /Locarno/i,
  schaffhausen: /Poster|FATart/i,
  basel: /demolition/i,
  gornergrat: /Marathon/i,
  "swiss-national-museum": /Cameo|Seal with|Gryllos/i,
  "lake-geneva": /swan/i,
  "lake-oeschinen": /Cow|Human looking/i,
  rigi: /hotel room/i,
  eiger: /polygonum/i,
  "swiss-museum-of-transport": /HB-HOH/i,
  "rhine-falls": /RABe/i,
  lucerne: /L(ö|oe)wendenkmal|Lion/i,
  amsterdam: /Sentinel|Copernicus/i,
  "anne-frank-house": /verkiezingen|Stemlokaal/i,
  annecy: /Homme statue|Parasol|Préfecture/i,
  bath: /Ordnance Survey/i,
  bordeaux: /Plan physique/i,
  brno: /Satan Rising/i,
  "canals-of-amsterdam": /Theatrum ichnographicum/i,
  como: /Villa Carlotta/i,
  evora: /Placa do|Alcárcova/i,
  fussen: /Tastmodell/i,
  "giants-causeway": /Meyers Universum/i,
  giethoorn: /Sign detailing/i,
  haarlem: /Grafiker/i,
  "hallstatter-see": /Cygnus/i,
  hamburg: /Friedhof|Krematorium|Santa cruz/i,
  "heidelberg-castle": /Hotel/i,
  "kunsthistorisches-museum": /Naturhistorisch/i,
  "lagos-portugal": /Pitka voda/i,
  liverpool: /Tattoo|Protest/i,
  "loch-ness": /monstro/i,
  lyon: /ADELE/i,
  nice: /Gherdëina|Ncisles/i,
  nordkette: /Schaf|Universitätsbrücke/i,
  olomouc: /Car Fest/i,
  oxford: /shield bug|Palomena/i,
  paris: /Lutetia|mairie/i,
  "palace-of-westminster": /Meyers Universum|Francis Dodd/i,
  rijksmuseum: /Royal Palace/i,
  ronda: /Mapa MTN/i,
  "royal-mile": /Rax me|Plaque/i,
  "st-vitus-cathedral": /eclipse/i,
  utrecht: /Belastingkantoor|Studentencomplex/i,
  valencia: /Station Clock/i,
  "van-gogh-museum": /Demonstratie|medewerker|Metsustraat/i,
  york: /railway station|Cyclists/i,
  "zell-am-see": /BHL/i,
  zugspitze: /Hypoberg|Fröttmaninger/i,
  "the-hague": /Babylon|Man and dog/i,
  "seville-cathedral": /DOsaY/i,
  "palace-of-versailles": /Plan du jardin/i,
  cologne: /50pfg/i,
  dresden: /fünf Millionen/i,
  fiesole: /1946/,
  "san-gimignano": /Monteriggioni|Window in a cafe/i,
  murano: /ACTV/,
  riomaggiore: /Backplate/i,
  manarola: /La Spezia/i,
  stresa: /Tipografica/i,
  sirmione: /Manerb/i,
  bolzano: /Graffiti/i,
  ortisei: /Model de ghips/i,
  orvieto: /CAMPAGNA DI ROMA/i,
  positano: /Meta, Italia/i,
  palermo: /Hibiscus/i,
  "hadrians-villa": /Annappes/i,
  "piazza-san-marco": /Piazza del Popolo|San Moise/i,
  "doges-palace": /Marciana/i,
  "sforza-castle": /Coat of Arms|Plaque/i,
  "museo-egizio": /Cairo/i,
  "piazza-maggiore": /G7/,
  "blue-grotto": /Meerjungfrauen|Penny Magazine/i,
  "bad-ischl": /HallstattHwy/i,
  gmunden: /Höckerschwan|Gnom/i,
  "st-anton-am-arlberg": /Hochwasser|Lawinenschäden/i,
  kitzbuhel: /town sign|Kröndlhorn/i,
  eisenstadt: /Orvide|Rongyos|MEHRSPRACHIG/i,
  naschmarkt: /Baustelle|Plan/i,
  "swarovski-crystal-worlds": /Wikivoyage/i,
  achensee: /Wikivoyage/i,
  traunsee: /Höckerschwan/i,
  dachstein: /Almsee/i,
  "hohe-tauern-national-park": /Vulpes/i,
  pfander: /Lindau|Lüftungsschacht|Fabrik/i,
  "lake-constance-austria": /Meersburg|satellit/i,
  bregenz: /Kinz Restaurant|Knoten/i,
  "semmering-railway": /GN Gl1/i,
  bangkok: /Prada/i,
  ayutthaya: /Plan of|Planta|Station Platform/i,
  lopburi: /Plan of|Planta/i,
  "ao-nang": /Maya Bay/i,
  "ko-samui": /COVID|Pride|infinity pool/i,
  "ko-pha-ngan": /Cerberilla/i,
  "ko-chang": /techno party/i,
  "bang-pa-in-royal-palace": /Nelumbo|Tetragonula|Streptopelia/i,
  "kanchanaburi-war-cemetery": /하계휴가/,
  "erawan-national-park": /Toilets/i,
  "erawan-museum": /Ancient City/i,
  "phuket-town": /Police-Station/i,
  "phuket-old-town": /Mango/i,
  "wat-phra-singh": /Chiang Rai/i,
  "phang-nga-bay": /Restaurant/i,
  "nong-khai": /ไตเติ้ล/,
  "golden-triangle": /ThanLwin/i,
  rasdhoo: /banner/i,
  eydhafushi: /Aishath/i,
  "velana-international-airport": /Monarch/i,
  "abu-dhabi": /Happy cat/i,
  "sharjah-museum-of-islamic-civilization": /Vladimir Medeyko/i,
  rodrigues: /Mo[cç]ambique|Karte|Eylanden|Zanguebar|Leipzig|[ÍI]ndico|ilhas/i,
  "pamplemousses-botanical-garden": /Narendra|Modi/i,
};

/** Without a contact in the User-Agent, Wikimedia allows about 10 requests a minute. */
process.env.WIKIMEDIA_MIN_INTERVAL_MS ??= process.env.WIKIMEDIA_CONTACT ? "400" : "6500";
process.env.WIKIMEDIA_MAX_RETRIES ??= "6";
const GROUP = 40;

async function save(generated: Generated) {
  await mkdir(path.dirname(OUT), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(generated).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(OUT, JSON.stringify(sorted, null, 2) + "\n");
  return Object.keys(sorted).length;
}

async function main() {
  const args = process.argv.slice(2);
  const missingOnly = args.includes("--missing");
  const only = new Set(args.filter((a) => !a.startsWith("--")));
  let existing: Generated = {};
  try {
    existing = JSON.parse(await readFile(OUT, "utf8")) as Generated;
  } catch {
    // first run
  }

  const entries = Object.values(catalogs)
    .flatMap((c) => c.entries)
    .filter((e) => (!only.size || only.has(e.slug)) && (!missingOnly || !existing[e.slug]));
  console.log(`Importing ${entries.length} places in groups of ${GROUP}…`);
  const failures: string[] = [];
  const started = Date.now();

  for (let i = 0; i < entries.length; i += GROUP) {
    const group = entries.slice(i, i + GROUP);
    const results = await fetchPlaces(
      group.map((e) => ({ key: e.slug, wikiTitle: e.wikiTitle, exclude: EXCLUDE[e.slug] })),
      (m) => console.log(`  · ${m}`),
    );
    for (const entry of group) {
      const result = results.get(entry.slug);
      if (!result || "error" in result) {
        failures.push(entry.slug);
        console.error(`✗ ${entry.slug}: ${result ? result.error : "no result"}`);
        continue;
      }
      const { facts, media } = result;
      existing[entry.slug] = { facts, media, importedAt: new Date().toISOString().slice(0, 10) };
      const resolved = facts.wikipediaUrl && decodeURIComponent(facts.wikipediaUrl.split("/wiki/")[1]).replace(/_/g, " ");
      if (resolved && resolved !== entry.wikiTitle) {
        console.warn(`⚠ ${entry.slug}: wikiTitle "${entry.wikiTitle}" redirects to "${resolved}" — use the exact article title.`);
      }
      console.log(
        `✓ ${entry.slug.padEnd(28)} ${facts.wikidataId.padEnd(10)} ${facts.coordinates.lat},${facts.coordinates.lng}  ${media.length} photo(s)`,
      );
    }
    // Keep progress if a long run is interrupted.
    await save(existing);
    console.log(`  · ${Math.min(i + GROUP, entries.length)}/${entries.length} done, ${Math.round((Date.now() - started) / 1000)} s`);
  }

  const total = await save(existing);
  console.log(`\nWrote ${total} places to ${path.relative(process.cwd(), OUT)}`);
  if (failures.length) {
    console.error(`Failed: ${failures.join(", ")}`);
    process.exitCode = 1;
  }
}

void main();
