# 3D Globe View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A photo-real, slowly rotating 3D Earth in space that people can drag and click to pick a country, on the landing page (`/`) and as a fifth "Globe" map mode in `/explore`.

**Architecture:** Two renderers share one set of pure helpers. The landing page uses Three.js through react-three-fiber (loaded lazily, client-only). The Explore map uses MapLibre 6.22's built-in globe projection with NASA GIBS Blue Marble tiles. Both use the same world outline file, country hit-test, card data, card UI and auto-spin timing.

**Tech Stack:** Next.js 16 App Router, React 19, MapLibre GL 6.22, three + @react-three/fiber, sharp (already installed transitively by Next), vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-19-globe-view-design.md`

## Global Constraints

- Surface is photo-real NASA Blue Marble imagery; no country names drawn on the imagery.
- Clicking a country shows a card first. Flying in happens only after **Explore**. Non-live countries show "Coming soon" with no Explore button; live countries glow.
- No continent step on the globe.
- Auto-spin: slow; pauses on interaction; resumes after 10 s idle; off under `prefers-reduced-motion: reduce`.
- Landing globe: Three.js. Explore globe: MapLibre. No other new rendering libraries.
- Landing photo grid stays, moved below the globe.
- Generated assets are committed: `public/globe/*`, `public/data/world-countries.geojson`.
- Attribution "NASA Blue Marble / GIBS" goes in Settings credits and the map attribution control.
- Every task ends with `npx tsc --noEmit`, `npx eslint src scripts tests --quiet` and `npx vitest run` passing.
- Commit after each task (the user asked to continue with this plan; commits stay local, no push).

## Deviations from the spec (found while checking sources)

- The spec names `world-countries-110m.geojson`. Natural Earth 1:110m has **no Maldives polygon**, and Maldives is live, so the world file is built from **1:50m** (≈ 840 KB) and named `public/data/world-countries.geojson`.
- The NASA cloud mosaic (`eoimages.gsfc.nasa.gov`) did not respond during planning. The cloud layer is derived from the NASA GIBS `MODIS_Terra_CorrectedReflectance_TrueColor` image of 2024-07-15 (clouds show as white), with the NASA Blue Marble cloud mosaic as a fallback source. Both are public-domain NASA imagery.
- The Milky Way band is drawn procedurally (a soft diagonal glow), because no small public-domain star texture was confirmed.

## File Structure

| File | Responsibility |
|---|---|
| `scripts/import-countries.ts` (modify) | Also writes `public/data/world-countries.geojson` (all countries, ISO code + name) |
| `scripts/import-globe-assets.ts` (create) | Downloads NASA imagery, writes `public/globe/*` |
| `src/lib/globe/types.ts` (create) | `WorldCountryCollection`, `CountryCardData` |
| `src/lib/globe/pick-country.ts` (create) | Sphere point → lng/lat; point-in-country hit test |
| `src/lib/globe/country-card.ts` (create) | Card data for any country code |
| `src/lib/globe/auto-spin.ts` (create) | Pure spin timing state machine |
| `src/lib/globe/use-auto-spin.ts` (create) | React hook around the state machine |
| `src/lib/globe/use-world-countries.ts` (create) | Fetches and caches the world outline file |
| `src/lib/globe/outline-lines.ts` (create) | Outline rings → line positions on the sphere |
| `src/components/globe/country-card.tsx` (create) | Shared card UI |
| `src/components/globe/country-list-dialog.tsx` (create) | Accessible country list |
| `src/components/globe/starfield.tsx` (create) | CSS star background for the map mode |
| `src/components/globe/landing-globe.tsx` (create) | Three.js scene |
| `src/components/globe/landing-hero.tsx` (create) | Hero: static image, lazy globe, card, list, fallback |
| `src/app/page.tsx` (modify) | Hero first, existing content below |
| `src/lib/maps/style.ts` (modify) | `MapMode` gains `"globe"`; `buildGlobeStyle` |
| `src/components/map/map-mode-switch.tsx` (modify) | "Globe" option |
| `src/components/map/atlas-map.tsx` (modify) | Globe projection, spin, click → card, starfield, Explore |
| `src/components/explore/explore-view.tsx` (modify) | World framing in globe mode |
| `src/components/settings/settings-view.tsx` (modify) | NASA credit |
| `tests/unit/globe-*.test.ts` (create) | Unit tests |
| `tests/e2e/globe.spec.ts` (create) | Landing list flow and Explore deep link |

---

### Task 1: World outline file

**Files:**
- Modify: `scripts/import-countries.ts`
- Create (generated): `public/data/world-countries.geojson`
- Test: `tests/unit/globe-world-file.test.ts`

**Interfaces:**
- Produces: `/data/world-countries.geojson`, a `FeatureCollection` whose features are `{ type: "Feature", id: number, properties: { code: string; name: string }, geometry: Polygon | MultiPolygon }` with coordinates rounded to 2 decimals. Every live country code appears.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/globe-world-file.test.ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogs } from "@/data/catalog";

describe("world outline file", () => {
  const world = JSON.parse(readFileSync("public/data/world-countries.geojson", "utf8")) as {
    features: { properties: { code: string; name: string }; geometry: { type: string } }[];
  };

  it("covers the whole world with ISO codes and names", () => {
    expect(world.features.length).toBeGreaterThan(170);
    for (const f of world.features) {
      expect(f.properties.code).toMatch(/^[A-Z]{2}$/);
      expect(f.properties.name.length).toBeGreaterThan(0);
    }
    const codes = world.features.map((f) => f.properties.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("includes every live country, including small islands", () => {
    const codes = new Set(world.features.map((f) => f.properties.code));
    for (const code of Object.keys(catalogs)) expect(codes.has(code), code).toBe(true);
  });
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run tests/unit/globe-world-file.test.ts`
Expected: FAIL with `ENOENT ... world-countries.geojson`.

- [ ] **Step 3: Extend the import script**

In `scripts/import-countries.ts`, add after the existing `await writeFile(metaPath, ...)` block inside `main()`:

```ts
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
```

Also update the header comment's Output list with `public/data/world-countries.geojson — whole-world outlines for the globe`.

- [ ] **Step 4: Generate and test**

Run: `npm run data:countries && ls -la public/data/world-countries.geojson && npx vitest run tests/unit/globe-world-file.test.ts`
Expected: "Wrote 60 countries." and "Wrote ~170 world outlines."; file size roughly 0.6–1.2 MB; test PASS. If a live code is missing (for example because Natural Earth uses `-99` for its ISO code), add a small `WORLD_CODE_FIX: Record<string, string>` keyed by `NAME_EN` (e.g. `"Norway": "NO"`) and use it when `code` fails the regex.

- [ ] **Step 5: Commit**

```bash
git add scripts/import-countries.ts public/data/world-countries.geojson tests/unit/globe-world-file.test.ts
git commit -m "Add whole-world country outlines for the globe"
```

---

### Task 2: Globe imagery assets

**Files:**
- Create: `scripts/import-globe-assets.ts`
- Create (generated): `public/globe/earth-day-4k.jpg`, `earth-day-2k.jpg`, `earth-ocean-mask-2k.png`, `earth-clouds-2k.png`, `earth-static.jpg`
- Modify: `package.json` (script `data:globe`)

**Interfaces:**
- Produces: the five files above. Day textures are equirectangular (2:1). The ocean mask is white over water. The cloud texture is white clouds on transparent.

- [ ] **Step 1: Add the script**

```ts
// scripts/import-globe-assets.ts
/**
 * Builds the landing globe's textures from public-domain NASA imagery.
 *
 *   npm run data:globe
 *
 * Output (public/globe/): earth-day-4k.jpg, earth-day-2k.jpg, earth-ocean-mask-2k.png,
 * earth-clouds-2k.png, earth-static.jpg. Credit: NASA Blue Marble / GIBS.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const OUT = path.join(process.cwd(), "public/globe");
const wms = (layer: string, time: string | null, w: number, h: number, format: "jpeg" | "png") =>
  "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0" +
  `&LAYERS=${layer}${time ? `&TIME=${time}` : ""}&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${w}&HEIGHT=${h}` +
  `&FORMAT=image/${format}${format === "png" ? "&TRANSPARENT=TRUE" : ""}`;

const DAY = wms("BlueMarble_ShadedRelief_Bathymetry", null, 4096, 2048, "jpeg");
const CLOUDY_DAY = wms("MODIS_Terra_CorrectedReflectance_TrueColor", "2024-07-15", 2048, 1024, "jpeg");
const CLOUD_FALLBACK = "https://eoimages.gsfc.nasa.gov/images/imagerecords/57000/57747/cloud_combined_2048.jpg";

async function download(url: string, timeoutMs = 120_000): Promise<Buffer> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) throw new Error(`Not an image (${type}) for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Clouds are the pixels that are bright and nearly grey in a true-colour image. */
async function cloudsFromTrueColour(jpeg: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(jpeg).resize(2048, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0, p = 0; i < data.length; i += 3, p += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const min = Math.min(r, g, b), max = Math.max(r, g, b);
    const grey = max - min < 40;
    const alpha = grey ? Math.max(0, Math.min(255, Math.round(((min - 120) / 100) * 255))) : 0;
    out[p] = out[p + 1] = out[p + 2] = 255;
    out[p + 3] = alpha;
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).blur(1.2).png().toBuffer();
}

/** White where the Blue Marble ocean is blue-dominant, black over land and ice. */
async function oceanMask(jpeg: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(jpeg).resize(2048, 1024).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height);
  for (let i = 0, p = 0; i < data.length; i += 3, p++) {
    const r = data[i], b = data[i + 2];
    out[p] = b > r + 12 && b < 200 ? 255 : 0;
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 1 } }).blur(1).png().toBuffer();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const day = await download(DAY);
  await sharp(day).resize(4096, 2048).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(OUT, "earth-day-4k.jpg"));
  await sharp(day).resize(2048, 1024).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(OUT, "earth-day-2k.jpg"));
  await sharp(day).resize(1024, 512).jpeg({ quality: 78, mozjpeg: true }).toFile(path.join(OUT, "earth-static.jpg"));
  await sharp(await oceanMask(day)).toFile(path.join(OUT, "earth-ocean-mask-2k.png"));

  let clouds: Buffer;
  try {
    clouds = await cloudsFromTrueColour(await download(CLOUDY_DAY));
  } catch (e) {
    console.warn(`True-colour clouds unavailable (${(e as Error).message}); trying the Blue Marble cloud mosaic.`);
    const grey = await download(CLOUD_FALLBACK, 180_000);
    // The mosaic is greyscale cloud cover: use it as the alpha of a white image.
    const alpha = await sharp(grey).resize(2048, 1024).greyscale().linear(1.4, -40).toColourspace("b-w").raw().toBuffer();
    const rgba = Buffer.alloc(2048 * 1024 * 4);
    for (let p = 0; p < 2048 * 1024; p++) {
      rgba[p * 4] = rgba[p * 4 + 1] = rgba[p * 4 + 2] = 255;
      rgba[p * 4 + 3] = alpha[p];
    }
    clouds = await sharp(rgba, { raw: { width: 2048, height: 1024, channels: 4 } }).png().toBuffer();
  }
  await sharp(clouds).toFile(path.join(OUT, "earth-clouds-2k.png"));
  console.log("Wrote globe textures to public/globe.");
}

void main();
```

Add to `package.json` scripts: `"data:globe": "tsx scripts/import-globe-assets.ts"`.

Note: `sharp` is installed as a dependency of Next. If `tsc` cannot resolve it from `scripts/`, run `npm i -D sharp` and commit the lockfile change.

- [ ] **Step 2: Generate and inspect**

Run: `npm run data:globe && ls -la public/globe && du -sh public/globe`
Expected: five files; total under 5 MB. Open `earth-ocean-mask-2k.png` (oceans white, land black, some noise in shallow water is fine) and `earth-clouds-2k.png` (cloud bands visible, land not shown). If the cloud image shows large land areas (deserts, snow), raise the grey threshold (`max - min < 40` → `< 30`) or the brightness floor (`120` → `140`) and rerun.

- [ ] **Step 3: Typecheck and lint**

Run: `npx tsc --noEmit && npx eslint src scripts tests --quiet`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add scripts/import-globe-assets.ts public/globe package.json package-lock.json
git commit -m "Add NASA globe textures and the script that builds them"
```

---

### Task 3: Country hit-testing

**Files:**
- Create: `src/lib/globe/types.ts`, `src/lib/globe/pick-country.ts`
- Test: `tests/unit/globe-pick-country.test.ts`

**Interfaces:**
- Produces:
  - `interface WorldCountry { code: string; name: string; bbox: [number, number, number, number]; polygons: [number, number][][][] }` (polygons → rings → [lng, lat]; ring 0 is the outer ring)
  - `interface WorldCountryCollection { type: "FeatureCollection"; features: { properties: { code: string; name: string }; geometry: { type: "Polygon" | "MultiPolygon"; coordinates: unknown } }[] }`
  - `parseWorldCountries(fc: WorldCountryCollection): WorldCountry[]`
  - `pickCountry(countries: WorldCountry[], lng: number, lat: number): WorldCountry | null`
  - `spherePointToLngLat(x: number, y: number, z: number): { lng: number; lat: number }` for a point on a unit sphere built with three's `SphereGeometry` (texture seam at the back, +Y north).

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/globe-pick-country.test.ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseWorldCountries, pickCountry, spherePointToLngLat, type WorldCountryCollection } from "@/lib/globe/pick-country";

const world = parseWorldCountries(JSON.parse(readFileSync("public/data/world-countries.geojson", "utf8")) as WorldCountryCollection);

describe("pickCountry", () => {
  it.each([
    [2.3522, 48.8566, "FR"],
    [79.8606, 6.9267, "LK"],
    [73.5089, 4.1755, "MV"],
    [55.4544, -4.6236, "SC"],
    [57.4989, -20.1619, "MU"],
    [179.5, -16.8, "FJ"],
    [-179.5, -16.8, "FJ"],
  ])("finds the country at %s, %s", (lng, lat, code) => {
    expect(pickCountry(world, lng, lat)?.code).toBe(code);
  });

  it("returns null in the open ocean", () => {
    expect(pickCountry(world, -30, 0)).toBeNull();
  });
});

describe("spherePointToLngLat", () => {
  it("maps the sphere's axes to longitude and latitude", () => {
    expect(spherePointToLngLat(0, 1, 0).lat).toBeCloseTo(90);
    expect(spherePointToLngLat(0, -1, 0).lat).toBeCloseTo(-90);
    const front = spherePointToLngLat(0, 0, 1);
    expect(front.lat).toBeCloseTo(0);
    expect(Math.abs(front.lng)).toBeCloseTo(180);
    expect(spherePointToLngLat(1, 0, 0).lng).toBeCloseTo(-90);
    expect(spherePointToLngLat(-1, 0, 0).lng).toBeCloseTo(90);
  });
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run tests/unit/globe-pick-country.test.ts`
Expected: FAIL, cannot resolve `@/lib/globe/pick-country`.

- [ ] **Step 3: Implement**

```ts
// src/lib/globe/types.ts
export interface CountryCardData {
  code: string;
  name: string;
  live: boolean;
  placeCount: number;
  cover: { url: string; alt: string } | null;
}
```

```ts
// src/lib/globe/pick-country.ts
export interface WorldCountryCollection {
  type: "FeatureCollection";
  features: {
    properties: { code: string; name: string };
    geometry: { type: "Polygon"; coordinates: [number, number][][] } | { type: "MultiPolygon"; coordinates: [number, number][][][] };
  }[];
}

export interface WorldCountry {
  code: string;
  name: string;
  bbox: [number, number, number, number];
  polygons: [number, number][][][];
}

export function parseWorldCountries(fc: WorldCountryCollection): WorldCountry[] {
  return fc.features.map((f) => {
    const polygons = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const poly of polygons)
      for (const [lng, lat] of poly[0]) {
        w = Math.min(w, lng); e = Math.max(e, lng); s = Math.min(s, lat); n = Math.max(n, lat);
      }
    return { code: f.properties.code, name: f.properties.name, bbox: [w, s, e, n], polygons };
  });
}

/** Even-odd ray cast. Rings that cross the antimeridian span nearly the whole bbox, so the bbox test still passes. */
function inRing(ring: [number, number][], lng: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pickCountry(countries: WorldCountry[], lng: number, lat: number): WorldCountry | null {
  for (const c of countries) {
    const [w, s, e, n] = c.bbox;
    // A bbox wider than 350° means the country crosses the antimeridian; skip the longitude test.
    const wide = e - w > 350;
    if (lat < s || lat > n || (!wide && (lng < w || lng > e))) continue;
    for (const poly of c.polygons) {
      if (!inRing(poly[0], lng, lat)) continue;
      if (poly.slice(1).some((hole) => inRing(hole, lng, lat))) continue;
      return c;
    }
  }
  return null;
}

/** Inverse of three's SphereGeometry UV layout: u = 0.5 + atan2(z, -x) / 2π, lng = (u - 0.5) * 360. */
export function spherePointToLngLat(x: number, y: number, z: number): { lng: number; lat: number } {
  const r = Math.hypot(x, y, z) || 1;
  const lat = (Math.asin(Math.max(-1, Math.min(1, y / r))) * 180) / Math.PI;
  let lng = (Math.atan2(z, -x) * 180) / Math.PI;
  if (lng > 180) lng -= 360;
  if (lng <= -180) lng += 360;
  return { lng, lat };
}
```

Note: Fiji's antimeridian rings in Natural Earth are stored with longitudes beyond ±180 or split; if the Fiji cases fail, normalise ring longitudes in `parseWorldCountries` so each ring is continuous (add or subtract 360 when a step exceeds 180) and test both `lng` and `lng ± 360` in `pickCountry`.

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/globe-pick-country.test.ts`
Expected: PASS (all 7 locations, ocean, sphere axes).

- [ ] **Step 5: Commit**

```bash
git add src/lib/globe/types.ts src/lib/globe/pick-country.ts tests/unit/globe-pick-country.test.ts
git commit -m "Add globe country hit-testing"
```

---

### Task 4: Card data

**Files:**
- Create: `src/lib/globe/country-card.ts`
- Test: `tests/unit/globe-country-card.test.ts`

**Interfaces:**
- Consumes: `CountryCardData` (Task 3); `listPlaces()`, `getCountry()` from `@/features/destinations/catalog`.
- Produces: `countryCardData(code: string, fallbackName: string): CountryCardData`. Live countries use the catalogue name, place count and the most popular place's first photo. Any other code is "coming soon" with the fallback name.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/globe-country-card.test.ts
import { describe, expect, it } from "vitest";
import { countryCardData } from "@/lib/globe/country-card";

describe("countryCardData", () => {
  it("describes a live country with its place count and a cover photo", () => {
    const card = countryCardData("lk", "Sri Lanka");
    expect(card).toMatchObject({ code: "LK", name: "Sri Lanka", live: true, placeCount: 55 });
    expect(card.cover?.url).toMatch(/^https:\/\//);
  });

  it("marks countries without curated places as coming soon", () => {
    expect(countryCardData("BR", "Brazil")).toEqual({ code: "BR", name: "Brazil", live: false, placeCount: 0, cover: null });
  });
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run tests/unit/globe-country-card.test.ts`
Expected: FAIL, cannot resolve `@/lib/globe/country-card`.

- [ ] **Step 3: Implement**

```ts
// src/lib/globe/country-card.ts
import { getCountry, listPlaces } from "@/features/destinations/catalog";
import type { CountryCardData } from "./types";

export function countryCardData(code: string, fallbackName: string): CountryCardData {
  const upper = code.toUpperCase();
  const country = getCountry(upper);
  const places = listPlaces().filter((p) => p.countryCode === upper);
  if (!country || country.status !== "live" || places.length === 0) {
    return { code: upper, name: country?.name ?? fallbackName, live: false, placeCount: 0, cover: null };
  }
  const coverPlace = [...places].sort((a, b) => b.popularity - a.popularity).find((p) => p.media[0]);
  return {
    code: upper,
    name: country.name,
    live: true,
    placeCount: places.length,
    cover: coverPlace ? { url: coverPlace.media[0].thumbUrl, alt: coverPlace.name } : null,
  };
}
```

The landing page is a server component, so it can call this directly. The Explore view runs in the browser; `catalog.ts` imports the generated JSON, which the Explore bundle already uses elsewhere only through the API. To keep the client bundle small, the Explore globe builds the same card from data it already has: `countries` from `useCountries()` (code, name, status, placeCount) and `places` from `usePlaces()`. Add a second export:

```ts
export function countryCardFromLists(
  code: string,
  fallbackName: string,
  countries: { code: string; name: string; status: "live" | "coming-soon"; placeCount: number }[],
  places: { countryCode: string; popularity: number; name: string; media: { thumbUrl: string }[] }[],
): CountryCardData {
  const upper = code.toUpperCase();
  const country = countries.find((c) => c.code === upper);
  if (!country || country.status !== "live") {
    return { code: upper, name: country?.name ?? fallbackName, live: false, placeCount: 0, cover: null };
  }
  const coverPlace = places
    .filter((p) => p.countryCode === upper)
    .sort((a, b) => b.popularity - a.popularity)
    .find((p) => p.media[0]);
  return {
    code: upper,
    name: country.name,
    live: true,
    placeCount: country.placeCount,
    cover: coverPlace ? { url: coverPlace.media[0].thumbUrl, alt: coverPlace.name } : null,
  };
}
```

Add a test: `countryCardFromLists("LK", "Sri Lanka", [{ code: "LK", name: "Sri Lanka", status: "live", placeCount: 55 }], [{ countryCode: "LK", popularity: 1, name: "Galle", media: [{ thumbUrl: "https://x/g.jpg" }] }])` returns `live: true`, `placeCount: 55`, `cover.url === "https://x/g.jpg"`.

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/globe-country-card.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/globe/country-card.ts tests/unit/globe-country-card.test.ts
git commit -m "Add globe country card data"
```

---

### Task 5: Auto-spin timing

**Files:**
- Create: `src/lib/globe/auto-spin.ts`, `src/lib/globe/use-auto-spin.ts`
- Test: `tests/unit/globe-auto-spin.test.ts`

**Interfaces:**
- Produces:
  - `interface SpinState { pausedAt: number | null; held: boolean }`
  - `initialSpin(): SpinState`
  - `spinInteracted(s: SpinState, now: number): SpinState` (drag, wheel, click)
  - `spinHold(s: SpinState, held: boolean, now: number): SpinState` (card open = held)
  - `spinRunning(s: SpinState, now: number, reducedMotion: boolean): boolean`
  - `SPIN_RESUME_MS = 10_000`
  - `useAutoSpin(): { running: () => boolean; interacted: () => void; hold: (held: boolean) => void }`

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/globe-auto-spin.test.ts
import { describe, expect, it } from "vitest";
import { initialSpin, spinHold, spinInteracted, spinRunning } from "@/lib/globe/auto-spin";

describe("auto-spin timing", () => {
  it("spins until touched, then resumes after 10 seconds", () => {
    let s = initialSpin();
    expect(spinRunning(s, 0, false)).toBe(true);
    s = spinInteracted(s, 1_000);
    expect(spinRunning(s, 5_000, false)).toBe(false);
    expect(spinRunning(s, 10_999, false)).toBe(false);
    expect(spinRunning(s, 11_000, false)).toBe(true);
  });

  it("stays paused while a card is open", () => {
    let s = spinHold(initialSpin(), true, 0);
    expect(spinRunning(s, 60_000, false)).toBe(false);
    s = spinHold(s, false, 60_000);
    expect(spinRunning(s, 69_999, false)).toBe(false);
    expect(spinRunning(s, 70_000, false)).toBe(true);
  });

  it("never spins under reduced motion", () => {
    expect(spinRunning(initialSpin(), 0, true)).toBe(false);
  });
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run tests/unit/globe-auto-spin.test.ts`
Expected: FAIL, cannot resolve `@/lib/globe/auto-spin`.

- [ ] **Step 3: Implement**

```ts
// src/lib/globe/auto-spin.ts
export const SPIN_RESUME_MS = 10_000;

export interface SpinState {
  pausedAt: number | null;
  held: boolean;
}

export const initialSpin = (): SpinState => ({ pausedAt: null, held: false });
export const spinInteracted = (s: SpinState, now: number): SpinState => ({ ...s, pausedAt: now });
export const spinHold = (s: SpinState, held: boolean, now: number): SpinState => ({ pausedAt: held ? s.pausedAt : now, held });

export function spinRunning(s: SpinState, now: number, reducedMotion: boolean): boolean {
  if (reducedMotion || s.held) return false;
  return s.pausedAt === null || now - s.pausedAt >= SPIN_RESUME_MS;
}
```

```ts
// src/lib/globe/use-auto-spin.ts
"use client";

import { useCallback, useEffect, useRef } from "react";
import { initialSpin, spinHold, spinInteracted, spinRunning, type SpinState } from "./auto-spin";

/** Timing only; each globe reads `running()` on every frame and applies its own rotation. */
export function useAutoSpin() {
  const state = useRef<SpinState>(initialSpin());
  const reduced = useRef(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduced.current = mq.matches;
    const onChange = () => (reduced.current = mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return {
    running: useCallback(() => spinRunning(state.current, performance.now(), reduced.current), []),
    interacted: useCallback(() => {
      state.current = spinInteracted(state.current, performance.now());
    }, []),
    hold: useCallback((held: boolean) => {
      state.current = spinHold(state.current, held, performance.now());
    }, []),
  };
}
```

- [ ] **Step 4: Run the test**

Run: `npx vitest run tests/unit/globe-auto-spin.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/globe/auto-spin.ts src/lib/globe/use-auto-spin.ts tests/unit/globe-auto-spin.test.ts
git commit -m "Add globe auto-spin timing"
```

---

### Task 6: Shared card, country list and world-file hook

**Files:**
- Create: `src/components/globe/country-card.tsx`, `src/components/globe/country-list-dialog.tsx`, `src/lib/globe/use-world-countries.ts`

**Interfaces:**
- Consumes: `CountryCardData`, `WorldCountry`, `parseWorldCountries`.
- Produces:
  - `<CountryCard card={CountryCardData} onExplore={(code: string) => void} onClose={() => void} />` — renders name, "N curated places" or "Coming soon", cover photo, **Explore** (live only), close button. `role="dialog"`, `aria-label={card.name}`.
  - `<CountryListDialog countries={{ code: string; name: string; live: boolean }[]} onPick={(code: string, name: string) => void} onClose={() => void} />` — searchable list; live countries first.
  - `useWorldCountries(): WorldCountry[] | null`

- [ ] **Step 1: World-file hook**

```ts
// src/lib/globe/use-world-countries.ts
"use client";

import { useEffect, useState } from "react";
import { parseWorldCountries, type WorldCountry, type WorldCountryCollection } from "./pick-country";

let cached: Promise<WorldCountry[]> | null = null;

export function useWorldCountries(): WorldCountry[] | null {
  const [countries, setCountries] = useState<WorldCountry[] | null>(null);
  useEffect(() => {
    cached ??= fetch("/data/world-countries.geojson")
      .then((r) => r.json() as Promise<WorldCountryCollection>)
      .then(parseWorldCountries);
    let alive = true;
    cached.then((c) => alive && setCountries(c)).catch(() => (cached = null));
    return () => {
      alive = false;
    };
  }, []);
  return countries;
}
```

- [ ] **Step 2: Card**

```tsx
// src/components/globe/country-card.tsx
"use client";

import { X } from "lucide-react";
import type { CountryCardData } from "@/lib/globe/types";

export function CountryCard({ card, onExplore, onClose }: { card: CountryCardData; onExplore: (code: string) => void; onClose: () => void }) {
  return (
    <div role="dialog" aria-label={card.name} className="panel pointer-events-auto w-[280px] overflow-hidden rounded-2xl">
      {card.cover && (
        // eslint-disable-next-line @next/next/no-img-element -- remote Commons thumbnail, same as map cards
        <img src={card.cover.url} alt={card.cover.alt} className="h-32 w-full object-cover" />
      )}
      <div className="flex items-start gap-2 p-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[22px] leading-tight text-pine">{card.name}</h2>
          <p className="mt-0.5 text-[12.5px] text-muted">{card.live ? `${card.placeCount} curated places` : "Coming soon"}</p>
          {card.live && (
            <button
              type="button"
              onClick={() => onExplore(card.code)}
              className="mt-3 rounded-lg bg-pine px-3.5 py-1.5 text-[13px] font-bold text-paper hover:bg-forest"
            >
              Explore {card.name}
            </button>
          )}
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-sage-50">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
```

Check that the classes `panel`, `text-pine`, `bg-sage-50`, `text-paper`, `bg-forest` exist in `src/app/globals.css`; they are used by `explore-view.tsx`.

- [ ] **Step 3: Country list dialog**

```tsx
// src/components/globe/country-list-dialog.tsx
"use client";

import { useState } from "react";

export function CountryListDialog({
  countries,
  onPick,
  onClose,
}: {
  countries: { code: string; name: string; live: boolean }[];
  onPick: (code: string, name: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const shown = countries
    .filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(b.live) - Number(a.live) || a.name.localeCompare(b.name));
  return (
    <div role="dialog" aria-modal="true" aria-label="Choose a country" className="panel pointer-events-auto flex max-h-[70vh] w-[320px] flex-col rounded-2xl p-3">
      <div className="flex items-center gap-2">
        <input
          autoFocus
          aria-label="Search countries"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search countries"
          className="h-9 flex-1 rounded-lg border border-line px-3 text-[13px]"
        />
        <button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-[13px] text-muted hover:text-pine">
          Close
        </button>
      </div>
      <ul className="mt-2 overflow-y-auto">
        {shown.map((c) => (
          <li key={c.code}>
            <button
              type="button"
              onClick={() => onPick(c.code, c.name)}
              className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-sage-50"
            >
              <span>{c.name}</span>
              {!c.live && <span className="text-[11px] text-muted">Coming soon</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 4: Typecheck and lint**

Run: `npx tsc --noEmit && npx eslint src scripts tests --quiet`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/globe src/lib/globe/use-world-countries.ts
git commit -m "Add shared globe card, country list and world outline hook"
```

---

### Task 7: Landing globe (Three.js)

**Files:**
- Create: `src/lib/globe/outline-lines.ts`, `src/components/globe/landing-globe.tsx`, `src/components/globe/landing-hero.tsx`
- Modify: `package.json` (add `three`, `@react-three/fiber`; dev `@types/three`)

**Interfaces:**
- Consumes: Tasks 3–6, `useAutoSpin`, textures from Task 2.
- Produces:
  - `outlineLinePositions(countries: WorldCountry[], live: Set<string>, radius: number): { live: Float32Array; other: Float32Array }` — pairs of xyz points for `THREE.LineSegments`.
  - `<LandingGlobe world cards liveCodes onPick(code, name) spin />` (default export, client only).
  - `<LandingHero cards list />` — used by `page.tsx`.

- [ ] **Step 1: Install**

Run: `npm i three @react-three/fiber && npm i -D @types/three`
Expected: installs without peer-dependency errors on React 19 (use `@react-three/fiber` v9 or later).

- [ ] **Step 2: Outline lines**

```ts
// src/lib/globe/outline-lines.ts
import type { WorldCountry } from "./pick-country";

/** three's SphereGeometry places lng/lat at this point (inverse of spherePointToLngLat). */
export function lngLatToSphere(lng: number, lat: number, r: number): [number, number, number] {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  return [-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta)];
}

export function outlineLinePositions(countries: WorldCountry[], live: Set<string>, radius: number) {
  const a: number[] = [];
  const b: number[] = [];
  for (const c of countries) {
    const out = live.has(c.code) ? a : b;
    for (const poly of c.polygons)
      for (const ring of poly)
        for (let i = 1; i < ring.length; i++) {
          // Skip segments that jump across the antimeridian; they would draw a line through the globe.
          if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) continue;
          out.push(...lngLatToSphere(ring[i - 1][0], ring[i - 1][1], radius), ...lngLatToSphere(ring[i][0], ring[i][1], radius));
        }
  }
  return { live: new Float32Array(a), other: new Float32Array(b) };
}
```

Add a unit test in `tests/unit/globe-pick-country.test.ts`: for lng/lat pairs `(0,0)`, `(55.45,-4.62)`, `(-73.5,4.17)`, `spherePointToLngLat(...lngLatToSphere(lng, lat, 1))` returns the same lng/lat within 1e-6.

- [ ] **Step 3: The scene**

```tsx
// src/components/globe/landing-globe.tsx
"use client";

import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { outlineLinePositions } from "@/lib/globe/outline-lines";
import { pickCountry, spherePointToLngLat, type WorldCountry } from "@/lib/globe/pick-country";

const R = 1;
const SPIN_RAD_PER_SEC = 0.035;

function Stars() {
  const positions = useMemo(() => {
    const n = 4000;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // Even points on a large sphere (deterministic seed so the sky is stable between renders).
      const u = Math.sin(i * 12.9898) * 43758.5453;
      const v = Math.sin(i * 78.233) * 12345.6789;
      const a = (u - Math.floor(u)) * Math.PI * 2;
      const z = (v - Math.floor(v)) * 2 - 1;
      const r = Math.sqrt(1 - z * z);
      arr.set([Math.cos(a) * r * 60, z * 60, Math.sin(a) * r * 60], i * 3);
    }
    return arr;
  }, []);
  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.12} sizeAttenuation color="#ffffff" transparent opacity={0.85} />
    </points>
  );
}

function MilkyWay() {
  const texture = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 512;
    const ctx = c.getContext("2d")!;
    const g = ctx.createLinearGradient(0, 120, 0, 392);
    g.addColorStop(0, "rgba(120,130,190,0)");
    g.addColorStop(0.5, "rgba(150,150,210,0.22)");
    g.addColorStop(1, "rgba(120,130,190,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 512);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
  return (
    <mesh rotation={[0.5, 0, 0.9]}>
      <sphereGeometry args={[58, 32, 32]} />
      <meshBasicMaterial map={texture} side={THREE.BackSide} transparent depthWrite={false} />
    </mesh>
  );
}

function Earth({
  world,
  live,
  onPick,
  running,
  interacted,
}: {
  world: WorldCountry[];
  live: Set<string>;
  onPick: (code: string, name: string) => void;
  running: () => boolean;
  interacted: () => void;
}) {
  const phone = typeof window !== "undefined" && window.innerWidth < 768;
  const [day, ocean, clouds] = useLoader(THREE.TextureLoader, [
    phone ? "/globe/earth-day-2k.jpg" : "/globe/earth-day-4k.jpg",
    "/globe/earth-ocean-mask-2k.png",
    "/globe/earth-clouds-2k.png",
  ]);
  day.colorSpace = THREE.SRGBColorSpace;
  day.anisotropy = 8;
  const group = useRef<THREE.Group>(null);
  const cloudMesh = useRef<THREE.Mesh>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const velocity = useRef({ x: 0, y: 0 });
  const lines = useMemo(() => outlineLinePositions(world, live, R * 1.002), [world, live]);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;
    if (!drag.current) {
      g.rotation.y += velocity.current.x;
      g.rotation.x = THREE.MathUtils.clamp(g.rotation.x + velocity.current.y, -0.6, 0.6);
      velocity.current.x *= 0.94;
      velocity.current.y *= 0.94;
      if (running()) g.rotation.y += SPIN_RAD_PER_SEC * dt;
    }
    if (cloudMesh.current) cloudMesh.current.rotation.y += 0.004 * dt;
  });

  const pick = (e: { point: THREE.Vector3 }) => {
    const local = group.current!.worldToLocal(e.point.clone());
    const { lng, lat } = spherePointToLngLat(local.x, local.y, local.z);
    const hit = pickCountry(world, lng, lat);
    if (hit) onPick(hit.code, hit.name);
  };

  return (
    <group ref={group} rotation={[0.25, -1.2, 0]}>
      <mesh
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, moved: false };
          interacted();
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !group.current) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
          group.current.rotation.y += dx * 0.005;
          group.current.rotation.x = THREE.MathUtils.clamp(group.current.rotation.x + dy * 0.005, -0.6, 0.6);
          velocity.current = { x: dx * 0.005, y: dy * 0.005 };
          d.x = e.clientX;
          d.y = e.clientY;
          interacted();
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved) pick(e);
        }}
        onPointerLeave={() => (drag.current = null)}
      >
        <sphereGeometry args={[R, 96, 96]} />
        <meshPhongMaterial map={day} specularMap={ocean} specular={new THREE.Color("#3a4a5a")} shininess={18} />
      </mesh>
      <mesh ref={cloudMesh} raycast={() => null}>
        <sphereGeometry args={[R * 1.012, 64, 64]} />
        <meshPhongMaterial map={clouds} transparent opacity={0.55} depthWrite={false} />
      </mesh>
      <lineSegments raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[lines.other, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#ffffff" transparent opacity={0.18} />
      </lineSegments>
      <lineSegments raycast={() => null}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[lines.live, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#9dffd0" transparent opacity={0.95} />
      </lineSegments>
      {/* Atmosphere rim */}
      <mesh scale={1.08} raycast={() => null}>
        <sphereGeometry args={[R, 64, 64]} />
        <shaderMaterial
          transparent
          side={THREE.BackSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          vertexShader={`varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`}
          fragmentShader={`varying vec3 vN; void main(){ float i = pow(0.72 - dot(vN, vec3(0.0,0.0,1.0)), 3.0); gl_FragColor = vec4(0.35,0.6,1.0,1.0) * i; }`}
        />
      </mesh>
    </group>
  );
}

function Zoom() {
  const { camera, gl } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.position.z = THREE.MathUtils.clamp(camera.position.z + e.deltaY * 0.002, 2.2, 5);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [camera, gl]);
  return null;
}

export default function LandingGlobe(props: {
  world: WorldCountry[];
  live: Set<string>;
  onPick: (code: string, name: string) => void;
  running: () => boolean;
  interacted: () => void;
  active: boolean;
}) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const onVis = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  const phone = typeof window !== "undefined" && window.innerWidth < 768;
  return (
    <Canvas
      camera={{ position: [0, 0, 3.1], fov: 40 }}
      dpr={[1, phone ? 1.5 : 2]}
      frameloop={visible && props.active ? "always" : "never"}
      gl={{ antialias: true, alpha: true }}
    >
      <ambientLight intensity={0.35} />
      <directionalLight position={[5, 2, 3]} intensity={2.2} />
      <Stars />
      <MilkyWay />
      <Earth world={props.world} live={props.live} onPick={props.onPick} running={props.running} interacted={props.interacted} />
      <Zoom />
    </Canvas>
  );
}
```

Pinch zoom: in `Zoom`, also listen for `touchstart`/`touchmove` on `gl.domElement`. When two touches are down, record the distance between them on `touchstart`; on `touchmove`, set `camera.position.z = clamp(startZ * startDistance / currentDistance, 2.2, 5)` and call `preventDefault()`. One-finger drags keep rotating the globe as above.

- [ ] **Step 4: The hero**

```tsx
// src/components/globe/landing-hero.tsx
"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { countryCardData } from "@/lib/globe/country-card";
import { useAutoSpin } from "@/lib/globe/use-auto-spin";
import { useWorldCountries } from "@/lib/globe/use-world-countries";
import { CountryCard } from "./country-card";
import { CountryListDialog } from "./country-list-dialog";

const LandingGlobe = dynamic(() => import("./landing-globe"), { ssr: false });

class GlobeBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function LandingHero({ overlay }: { overlay: ReactNode }) {
  const router = useRouter();
  const world = useWorldCountries();
  const spin = useAutoSpin();
  const [picked, setPicked] = useState<{ code: string; name: string } | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [inView, setInView] = useState(true);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => spin.hold(Boolean(picked) || listOpen), [picked, listOpen, spin]);

  const live = new Set((world ?? []).filter((c) => countryCardData(c.code, c.name).live).map((c) => c.code));
  const list = (world ?? []).map((c) => ({ code: c.code, name: c.name, live: live.has(c.code) }));
  const card = picked ? countryCardData(picked.code, picked.name) : null;
  const still = (
    // eslint-disable-next-line @next/next/no-img-element -- static fallback texture
    <img src="/globe/earth-static.jpg" alt="" className="absolute left-1/2 top-1/2 w-[min(80vw,560px)] -translate-x-1/2 -translate-y-1/2 rounded-full" />
  );

  return (
    <section ref={ref} className="relative h-[100dvh] w-full overflow-hidden bg-[#02030a]" aria-label="Spin the globe and pick a country">
      <GlobeBoundary fallback={still}>
        {world ? (
          <LandingGlobe world={world} live={live} onPick={(code, name) => setPicked({ code, name })} running={spin.running} interacted={spin.interacted} active={inView} />
        ) : (
          still
        )}
      </GlobeBoundary>
      <div className="pointer-events-none absolute inset-0">{overlay}</div>
      <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 flex-col items-center gap-3">
        {card && <CountryCard card={card} onExplore={(code) => router.push(`/explore?country=${code}`)} onClose={() => setPicked(null)} />}
        {listOpen ? (
          <CountryListDialog countries={list} onPick={(code, name) => { setPicked({ code, name }); setListOpen(false); }} onClose={() => setListOpen(false)} />
        ) : (
          <button type="button" onClick={() => setListOpen(true)} className="floating rounded-xl px-3.5 py-2 text-[13px] font-semibold text-pine">
            Choose a country
          </button>
        )}
      </div>
      {!world && (
        <noscript>
          <p className="absolute bottom-20 left-1/2 -translate-x-1/2 text-white">Turn on JavaScript to spin the globe.</p>
        </noscript>
      )}
    </section>
  );
}
```

`countryCardData` imports the full catalogue JSON. If `next build` shows the landing page's client bundle growing by more than ~1 MB because of this, pass the live codes and card data from the server `page.tsx` as props instead (the server can call `listCountries()` and `countryCardData`).

- [ ] **Step 5: Temporary mount for a visual check**

Temporarily render `<LandingHero overlay={null} />` at the top of `src/app/page.tsx`, run the dev server, and open `http://localhost:3210/` in the browser. Take a screenshot. Expected: Earth on a starfield with a blue rim, clouds, faint borders, live countries in green; dragging turns it; a click on Sri Lanka opens a card with "55 curated places" and **Explore Sri Lanka**; a click on Brazil shows "Coming soon". Fix orientation if a click returns the wrong country (compare with Task 3's sphere test). Remove the temporary mount afterwards.

- [ ] **Step 6: Typecheck, lint, tests, commit**

Run: `npx tsc --noEmit && npx eslint src scripts tests --quiet && npx vitest run`

```bash
git add package.json package-lock.json src/lib/globe/outline-lines.ts src/components/globe tests/unit/globe-pick-country.test.ts
git commit -m "Add the Three.js landing globe"
```

---

### Task 8: Landing page layout

**Files:**
- Modify: `src/app/page.tsx`

**Interfaces:**
- Consumes: `<LandingHero overlay />` (Task 7).

- [ ] **Step 1: Restructure the page**

In `src/app/page.tsx`:
- Add `import { LandingHero } from "@/components/globe/landing-hero";`.
- Replace the outer `<div className="min-h-dvh overflow-y-auto bg-paper">` with a fragment.
- Move the existing `<header>` and the hero `<section className="mt-12 grid ...">`'s left column (eyebrow, h1, paragraph, buttons, `ContinueTrip`) into the `overlay` prop, wrapped in `<div className="pointer-events-auto mx-auto flex max-w-5xl flex-col px-5 pt-8 text-white md:px-10">`, with the text colours changed to white/`text-white/80` so they read on the dark sky. Keep the buttons' own styles.
- Render `<LandingHero overlay={...} />` first.
- Below it, render the rest of the current page inside `<div className="bg-paper"><div className="mx-auto flex max-w-5xl flex-col px-5 pb-16 pt-12 md:px-10">`: the photo grid `<ul>` (now full width, `md:grid-cols-3` with the first item `md:col-span-1`), the "How it works" section and the "My Trips" link.

- [ ] **Step 2: Browser check**

Open `http://localhost:3210/` at 1440×900 and 390×844. Expected: globe fills the first screen with the title and buttons readable; scrolling reveals the photo grid and the rest; **Explore Sri Lanka** on the card opens `/explore?country=LK` with Sri Lanka framed and its Travel panel open; **Choose a country** → search "Maldives" → card → Explore opens the Maldives.

- [ ] **Step 3: Typecheck, lint, commit**

```bash
npx tsc --noEmit && npx eslint src scripts tests --quiet
git add src/app/page.tsx
git commit -m "Put the globe on the landing page"
```

---

### Task 9: Globe map mode style

**Files:**
- Modify: `src/lib/maps/style.ts`, `src/components/map/map-mode-switch.tsx`
- Create: `src/components/globe/starfield.tsx`
- Test: `tests/unit/globe-style.test.ts`

**Interfaces:**
- Produces: `MapMode` includes `"globe"`; `buildGlobeStyle(fallback: boolean): StyleSpecification` (Blue Marble tiles, or the Classic look when `fallback` is true); `GLOBE_ATTRIBUTION`; `<Starfield />`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/unit/globe-style.test.ts
import { describe, expect, it } from "vitest";
import { buildGlobeStyle } from "@/lib/maps/style";

describe("globe style", () => {
  it("uses NASA Blue Marble tiles on a transparent background with a globe projection", () => {
    const style = buildGlobeStyle(false);
    expect(style.projection).toEqual({ type: "globe" });
    const tiles = style.sources["blue-marble"];
    expect(tiles.type === "raster" && tiles.tiles?.[0]).toContain("BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg");
    const bg = style.layers.find((l) => l.id === "background");
    expect(bg?.type === "background" && bg.paint?.["background-opacity"]).toBe(0);
  });
});
```

- [ ] **Step 2: Run it to confirm it fails**

Run: `npx vitest run tests/unit/globe-style.test.ts`
Expected: FAIL, `buildGlobeStyle` is not exported.

- [ ] **Step 3: Implement the style**

In `src/lib/maps/style.ts` change the type and add:

```ts
export type MapMode = "classic" | "terrain" | "illustrated" | "cartoon" | "globe";

export const GLOBE_ATTRIBUTION = "NASA Blue Marble / GIBS";

/** Photo-real globe. `fallback` draws the Classic vector look instead when the NASA tiles fail. */
export function buildGlobeStyle(fallback: boolean): StyleSpecification {
  if (fallback) {
    const classic = buildAtlasStyle(getMapProvider(), "classic");
    return { ...classic, projection: { type: "globe" } };
  }
  return {
    version: 8,
    name: "ATLAS globe",
    projection: { type: "globe" },
    sources: {
      "blue-marble": {
        type: "raster",
        tiles: [
          "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg",
        ],
        tileSize: 256,
        maxzoom: 8,
        attribution: GLOBE_ATTRIBUTION,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#02030a", "background-opacity": 0 } },
      { id: "blue-marble", type: "raster", source: "blue-marble" },
    ],
    sky: {
      "sky-color": "#02030a",
      "horizon-color": "#6fa8ff",
      "fog-color": "#02030a",
      "sky-horizon-blend": 0.5,
      "horizon-fog-blend": 0.5,
      "fog-ground-blend": 0.9,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0],
    },
  };
}
```

Add `import { getMapProvider } from "@/lib/providers/maps";` if it is not already imported. If `tsc` rejects `projection` or the `sky` keys, check the exact names in `node_modules/@maplibre/maplibre-gl-style-spec` typings and use those.

- [ ] **Step 4: Mode switch and starfield**

In `map-mode-switch.tsx`, import `Globe2` from `lucide-react` and add `{ value: "globe", label: "Globe", icon: Globe2 }` as the first entry of the list.

```tsx
// src/components/globe/starfield.tsx
/** CSS starfield shown behind the transparent globe map. */
export function Starfield() {
  return (
    <div
      aria-hidden
      className="absolute inset-0 bg-[#02030a]"
      style={{
        backgroundImage:
          "radial-gradient(1px 1px at 20% 30%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 70% 60%, #fff 50%, transparent 51%), radial-gradient(1.5px 1.5px at 40% 80%, #cfd8ff 50%, transparent 51%), radial-gradient(1px 1px at 85% 15%, #fff 50%, transparent 51%), radial-gradient(ellipse 60% 18% at 50% 50%, rgba(140,150,220,0.18), transparent 70%)",
        backgroundSize: "240px 240px, 300px 300px, 360px 360px, 200px 200px, 100% 100%",
      }}
    />
  );
}
```

- [ ] **Step 5: Test, typecheck, lint, commit**

Run: `npx vitest run tests/unit/globe-style.test.ts && npx tsc --noEmit && npx eslint src scripts tests --quiet`

```bash
git add src/lib/maps/style.ts src/components/map/map-mode-switch.tsx src/components/globe/starfield.tsx tests/unit/globe-style.test.ts
git commit -m "Add the globe map style and mode switch entry"
```

---

### Task 10: Globe behaviour in the Explore map

**Files:**
- Modify: `src/components/map/atlas-map.tsx`, `src/components/explore/explore-view.tsx`

**Interfaces:**
- Consumes: `buildGlobeStyle`, `Starfield`, `useWorldCountries`, `pickCountry`, `countryCardFromLists`, `CountryCard`, `useAutoSpin`.
- Produces: `AtlasMapProps` gains `globeCountries?: (Country & { placeCount: number })[]`, `liveCodes?: string[]` and `onGlobeExplore?: (code: string) => void`. Card covers come from the existing `places` prop.

- [ ] **Step 1: Style selection**

In `atlas-map.tsx`, add state `const [globeFallback, setGlobeFallback] = useState(false);` and a helper inside the component:

```ts
const styleFor = (m: MapMode) => (m === "globe" ? buildGlobeStyle(globeFallback) : buildAtlasStyle(provider, m));
```

Use `styleFor(latest.current.mode)` where the map is created (line ~269) and `styleFor(mode)` in the mode-switch effect (line ~399). Add `globeFallback` to that effect's dependency list.

- [ ] **Step 2: Projection and framing when the mode changes**

Add an effect after the mode-switch effect:

```ts
  // Globe mode: whole world, low zoom, free camera. Other modes return to flat Mercator.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    if (mode === "globe") {
      map.setMaxBounds(null);
      map.setMinZoom(0.8);
      map.easeTo({ zoom: Math.min(map.getZoom(), 1.6), pitch: 0, duration: 900 });
    } else {
      map.setMinZoom(WORLD_MIN_ZOOM);
      constrainToRegion(map, latest.current.region ?? null);
    }
  }, [mode, styleReady]);
```

In `explore-view.tsx`, pass `region={s.mapMode === "globe" ? null : region.bounds}` so the continent clamp does not fight the globe.

- [ ] **Step 3: Outlines and live glow on the globe**

In `addOverlays`, when `mode === "globe"`, also add:

```ts
  if (mode === "globe" && !map.getSource("world")) {
    map.addSource("world", { type: "geojson", data: "/data/world-countries.geojson", promoteId: "code" });
    map.addLayer({ id: "world-line", type: "line", source: "world", paint: { "line-color": "#ffffff", "line-opacity": 0.25, "line-width": 0.6 } });
    map.addLayer({
      id: "world-live",
      type: "line",
      source: "world",
      filter: ["in", ["get", "code"], ["literal", liveCodes]],
      paint: { "line-color": "#9dffd0", "line-opacity": 0.95, "line-width": 1.6 },
    });
  }
```

Pass `liveCodes: string[]` into `addOverlays` from `latest.current` (add `liveCodes` to `AtlasMapProps`; `explore-view.tsx` passes `countries.filter((c) => c.status === "live").map((c) => c.code)`).

- [ ] **Step 4: Click → card**

Add state `const [globePick, setGlobePick] = useState<{ code: string; name: string } | null>(null);` and the world outlines via `const world = useWorldCountries();` (store `world` in `latest.current`). In the map `click` handler, before the existing country logic:

```ts
      if (latest.current.mode === "globe") {
        const hit = latest.current.world ? pickCountry(latest.current.world, e.lngLat.lng, e.lngLat.lat) : null;
        setGlobePick(hit ? { code: hit.code, name: hit.name } : null);
        return;
      }
```

Render, inside the map wrapper (the element that holds `containerRef`; make it `relative`):

```tsx
      {mode === "globe" && <Starfield />}
      {mode === "globe" && globePick && globeCountries && (
        <div className="absolute bottom-6 left-1/2 z-10 -translate-x-1/2">
          <CountryCard
            card={countryCardFromLists(globePick.code, globePick.name, globeCountries, places)}
            onExplore={(code) => {
              setGlobePick(null);
              onGlobeExplore?.(code);
            }}
            onClose={() => setGlobePick(null)}
          />
        </div>
      )}
```

The `Starfield` must sit **behind** the canvas: render it before the `containerRef` div and give the canvas container `relative z-[1]`. Clear `globePick` whenever `mode` changes (in the mode effect).

In `explore-view.tsx`:

```tsx
        globeCountries={countries}
        onGlobeExplore={(code) => {
          const c = countries.find((x) => x.code === code);
          if (!c) return;
          s.setMapMode("classic");
          selectCountry(c);
        }}
```

- [ ] **Step 5: Spin and fallback**

Add `const spin = useAutoSpin();` in `AtlasMap`. In an effect depending on `[mode, styleReady]`, when `mode === "globe"`:
- `map.on("mousedown" | "touchstart" | "wheel" | "dragstart", spin.interacted)`.
- A `requestAnimationFrame` loop: if `spin.running()` and the map is not moving from user input, `map.setCenter([map.getCenter().lng + 0.02, map.getCenter().lat])` (about one turn every 5 minutes at 60 fps).
- Clean up listeners and cancel the frame on mode change or unmount.
- Call `spin.hold(Boolean(globePick))` in an effect.

In the existing `map.on("error")` handler, add: if `latest.current.mode === "globe"` and the error's source is `blue-marble`, count failures in a ref; after 6 failed tiles call `setGlobeFallback(true)`.

- [ ] **Step 6: Browser check**

Open `http://localhost:3210/explore`, choose **Globe**. Expected: photo-real Earth on stars, slow spin, drag to turn, live countries outlined in green; click Sri Lanka → card → **Explore Sri Lanka** switches to Classic, frames Sri Lanka and opens the Travel panel; click Brazil → "Coming soon"; switching to Classic returns to the flat map framed on the continent. Screenshot each state.

- [ ] **Step 7: Typecheck, lint, tests, commit**

```bash
npx tsc --noEmit && npx eslint src scripts tests --quiet && npx vitest run
git add src/components/map/atlas-map.tsx src/components/explore/explore-view.tsx
git commit -m "Make the globe map mode interactive"
```

---

### Task 11: Credits, end-to-end test and final verification

**Files:**
- Modify: `src/components/settings/settings-view.tsx`, `README.md`
- Create: `tests/e2e/globe.spec.ts`

- [ ] **Step 1: Credits**

In the Settings credits list, extend the Maps line with: `Globe imagery: NASA Blue Marble Next Generation and GIBS (NASA EOSDIS).`

In `README.md`, add one sentence to the Explore bullet: `A photo-real 3D globe (landing page and the Globe map style) lets you spin the Earth and pick a country; globe imagery is NASA Blue Marble.`

- [ ] **Step 2: End-to-end test**

```ts
// tests/e2e/globe.spec.ts
import { expect, test } from "@playwright/test";

test("landing page lets you choose a country without the globe", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Choose a country" }).click();
  await page.getByRole("textbox", { name: "Search countries" }).fill("Sri Lanka");
  await page.getByRole("button", { name: "Sri Lanka" }).click();
  const card = page.getByRole("dialog", { name: "Sri Lanka" });
  await expect(card.getByText("55 curated places")).toBeVisible();
  await card.getByRole("button", { name: "Explore Sri Lanka" }).click();
  await expect(page).toHaveURL(/\/explore\?country=LK/);
});

test("globe map style opens and shows a country card", async ({ page }) => {
  await page.goto("/explore");
  await expect(page.getByText("Drawing the map…")).toBeHidden({ timeout: 30_000 });
  await page.getByRole("radio", { name: "Globe map" }).click();
  await expect(page.getByRole("radio", { name: "Globe map" })).toHaveAttribute("aria-checked", "true");
});
```

The country list button's accessible name is its text "Sri Lanka" (the "Coming soon" span is absent for live countries). If the search also matches another name, use `{ name: "Sri Lanka", exact: true }`.

- [ ] **Step 3: Run everything**

Run: `npx tsc --noEmit && npx eslint src scripts tests --quiet && npx vitest run && npm run build && npx playwright test tests/e2e/globe.spec.ts`
Expected: all pass; build succeeds. Report the landing page's First Load JS from the build output.

- [ ] **Step 4: Reduced motion and fallback check**

In the browser, emulate `prefers-reduced-motion: reduce` (DevTools → Rendering) and reload `/`: the globe does not spin on its own but still drags. Disable WebGL (or use the error boundary by temporarily throwing in `LandingGlobe`) and confirm the still Earth image and **Choose a country** still work; revert the temporary throw.

- [ ] **Step 5: Commit**

```bash
git add src/components/settings/settings-view.tsx README.md tests/e2e/globe.spec.ts
git commit -m "Add globe credits, docs and end-to-end checks"
```
