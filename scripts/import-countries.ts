/**
 * Builds the country overlay from Natural Earth 1:50m admin-0 boundaries
 * (public domain): Europe, plus the countries ATLAS curates elsewhere.
 *
 *   npm run data:countries
 *
 * Output:
 *   public/data/europe-countries.geojson  — polygons for hit-testing/highlight
 *   src/data/generated/countries.generated.json — metadata (bbox, centre)
 *   public/data/world-countries.geojson — whole-world outlines for the globe
 */
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

const SOURCE = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson";

// Natural Earth lists these outside "Europe" but they belong with it.
const INCLUDE_EXTRA = new Set(["CY", "TR", "GE", "AM", "AZ"]);
// Curated countries beyond Europe; all of their polygons are kept.
const INCLUDE_WORLD = new Set(["TH", "AE", "SC", "LK", "MU", "MV", "VN"]);
// Natural Earth's 1:50m Maldives is a single small piece; the chain runs about 0.7°S to 7.1°N.
const BBOX_OVERRIDE: Record<string, [number, number, number, number]> = {
  MV: [72.6, -0.7, 73.8, 7.1],
  // Outer islands (Aldabra, Farquhar; Rodrigues) sit outside the main-island polygon.
  SC: [46.2, -10.3, 56.1, -3.6],
  MU: [57.2, -20.6, 63.6, -19.2],
  // Southern coast (Mirissa, 5.9°N) falls just outside the Natural Earth polygon's extent.
  LK: [79.6, 5.85, 81.95, 9.9],
  // Natural Earth's northern edge stops short of the Lũng Cú flag tower, near Vietnam's northernmost point (23.39°N).
  VN: [102.1, 8.5, 109.5, 23.4],
};
// Excluded: antimeridian-spanning extent makes it unsuitable for fit-to-country.
const EXCLUDE = new Set(["RU"]);

type Position = [number, number];
type Polygon = Position[][];
interface Feature {
  properties: Record<string, string | number | null>;
  geometry: { type: "Polygon"; coordinates: Polygon } | { type: "MultiPolygon"; coordinates: Polygon[] };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

async function main() {
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`Natural Earth download failed: ${res.status}`);
  const data = (await res.json()) as { features: Feature[] };

  const features = [];
  const meta = [];
  for (const f of data.features) {
    const code = String(f.properties.ISO_A2_EH ?? f.properties.ISO_A2 ?? "");
    const continent = f.properties.CONTINENT;
    if (!/^[A-Z]{2}$/.test(code) || EXCLUDE.has(code)) continue;
    const world = INCLUDE_WORLD.has(code);
    if (continent !== "Europe" && !INCLUDE_EXTRA.has(code) && !world) continue;

    const polygons: Polygon[] = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    // Drop overseas territories far outside Europe (e.g. French Guiana) for bbox purposes.
    const european = world
      ? polygons
      : polygons.filter((poly) => poly[0].every(([lng, lat]) => lng > -32 && lng < 60 && lat > 27 && lat < 82));
    if (european.length === 0) continue;

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const poly of european)
      for (const [x, y] of poly[0]) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }

    const name = String(f.properties.NAME_EN ?? f.properties.NAME);
    features.push({
      type: "Feature",
      id: features.length + 1,
      properties: { code, name },
      geometry: {
        type: "MultiPolygon",
        coordinates: european.map((poly) => poly.map((ring) => ring.map(([x, y]) => [round(x), round(y)]))),
      },
    });
    meta.push({
      code,
      name,
      currency: "",
      bbox: BBOX_OVERRIDE[code] ?? [round(minX), round(minY), round(maxX), round(maxY)],
      center: {
        lng: round(Number(f.properties.LABEL_X ?? (minX + maxX) / 2)),
        lat: round(Number(f.properties.LABEL_Y ?? (minY + maxY) / 2)),
      },
    });
  }

  meta.sort((a, b) => a.name.localeCompare(b.name));
  const geojsonPath = path.join(process.cwd(), "public/data/europe-countries.geojson");
  const metaPath = path.join(process.cwd(), "src/data/generated/countries.generated.json");
  await mkdir(path.dirname(geojsonPath), { recursive: true });
  await mkdir(path.dirname(metaPath), { recursive: true });
  await writeFile(geojsonPath, JSON.stringify({ type: "FeatureCollection", features }));
  await writeFile(metaPath, JSON.stringify(meta, null, 2) + "\n");
  console.log(`Wrote ${features.length} countries.`);

  // Whole-world outlines for the globe. 1:50m (not 1:110m) because 1:110m drops small island
  // nations such as the Maldives, which ATLAS curates.
  const worldFeatures = [];
  const seen = new Set<string>();
  for (const f of data.features) {
    const code = String(f.properties.ISO_A2_EH ?? f.properties.ISO_A2 ?? "");
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    const polygons: Polygon[] = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    worldFeatures.push({
      type: "Feature",
      id: worldFeatures.length + 1,
      properties: { code, name: String(f.properties.NAME_EN ?? f.properties.NAME) },
      geometry: {
        type: "MultiPolygon",
        coordinates: polygons.map((poly) => poly.map((ring) => ring.map(([x, y]) => [r2(x), r2(y)]))),
      },
    });
  }
  const worldPath = path.join(process.cwd(), "public/data/world-countries.geojson");
  await writeFile(worldPath, JSON.stringify({ type: "FeatureCollection", features: worldFeatures }));
  console.log(`Wrote ${worldFeatures.length} world outlines.`);
}

void main();
