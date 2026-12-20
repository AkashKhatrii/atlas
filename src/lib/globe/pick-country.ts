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

/** Shift longitudes by ±360 so consecutive vertices never jump the antimeridian. */
function unwrapRing(ring: [number, number][]): [number, number][] {
  if (ring.length === 0) return [];
  const out: [number, number][] = [[ring[0][0], ring[0][1]]];
  for (let i = 1; i < ring.length; i++) {
    let lng = ring[i][0];
    const prev = out[i - 1][0];
    while (lng - prev > 180) lng -= 360;
    while (lng - prev < -180) lng += 360;
    out.push([lng, ring[i][1]]);
  }
  return out;
}

function wrapLng(lng: number): number {
  let wrapped = lng;
  while (wrapped > 180) wrapped -= 360;
  while (wrapped < -180) wrapped += 360;
  return wrapped;
}

export function parseWorldCountries(fc: WorldCountryCollection): WorldCountry[] {
  return fc.features.map((f) => {
    const raw = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const polygons = raw.map((poly) => poly.map((ring) => unwrapRing(ring)));
    let w = Infinity,
      s = Infinity,
      e = -Infinity,
      n = -Infinity;
    for (const poly of polygons)
      for (const [lng, lat] of poly[0]) {
        w = Math.min(w, lng);
        e = Math.max(e, lng);
        s = Math.min(s, lat);
        n = Math.max(n, lat);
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

function inPolygon(poly: [number, number][][], lng: number, lat: number): boolean {
  if (!inRing(poly[0], lng, lat)) return false;
  return !poly.slice(1).some((hole) => inRing(hole, lng, lat));
}

export function pickCountry(countries: WorldCountry[], lng: number, lat: number): WorldCountry | null {
  const queryLng = wrapLng(lng);
  const lngCandidates = [queryLng, queryLng + 360, queryLng - 360];
  for (const c of countries) {
    const [w, s, e, n] = c.bbox;
    if (lat < s || lat > n) continue;
    // A bbox wider than 350° means the country crosses the antimeridian; skip the longitude test.
    const wide = e - w > 350;
    if (!wide && !lngCandidates.some((candidate) => candidate >= w && candidate <= e)) continue;
    for (const poly of c.polygons) {
      if (lngCandidates.some((candidate) => inPolygon(poly, candidate, lat))) return c;
    }
  }
  return null;
}

/**
 * Inverse of a Three.js SphereGeometry whose texture seam sits at the back (+Z)
 * and +Y is north: +Z → ±180°, +X → −90°, −X → +90°, −Z → 0°.
 */
export function spherePointToLngLat(x: number, y: number, z: number): { lng: number; lat: number } {
  const r = Math.hypot(x, y, z) || 1;
  const lat = (Math.asin(Math.max(-1, Math.min(1, y / r))) * 180) / Math.PI;
  let lng = (Math.atan2(-x, -z) * 180) / Math.PI;
  if (lng > 180) lng -= 360;
  if (lng <= -180) lng += 360;
  return { lng, lat };
}
