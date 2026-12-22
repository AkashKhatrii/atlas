import type { WorldCountry } from "./pick-country";

export interface CountryLabel {
  code: string;
  name: string;
  lng: number;
  lat: number;
  span: number;
}

function wrapLng(lng: number): number {
  let wrapped = lng;
  while (wrapped > 180) wrapped -= 360;
  while (wrapped < -180) wrapped += 360;
  return wrapped;
}

function ringArea(ring: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return Math.abs(area) / 2;
}

function ringCentroid(ring: [number, number][]): [number, number] {
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    const cross = x1 * y2 - x2 * y1;
    area += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    const lng = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
    const lat = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
    return [wrapLng(lng), lat];
  }
  area *= 0.5;
  return [wrapLng(cx / (6 * area)), cy / (6 * area)];
}

function ringSpan(ring: [number, number][]): number {
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity;
  for (const [lng, lat] of ring) {
    w = Math.min(w, lng);
    e = Math.max(e, lng);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  return Math.max(e - w, n - s);
}

/** Label anchor on the largest landmass, so overseas territories do not pull the name into the ocean. */
export function countryLabelPoint(country: WorldCountry): CountryLabel {
  let best: { area: number; lng: number; lat: number; span: number } | null = null;
  for (const poly of country.polygons) {
    const ring = poly[0];
    if (!ring?.length) continue;
    const area = ringArea(ring);
    const [lng, lat] = ringCentroid(ring);
    const span = ringSpan(ring);
    if (!best || area > best.area) best = { area, lng, lat, span };
  }
  if (!best) {
    const [w, s, e, n] = country.bbox;
    return { code: country.code, name: country.name, lng: wrapLng((w + e) / 2), lat: (s + n) / 2, span: Math.max(e - w, n - s) };
  }
  return { code: country.code, name: country.name, lng: best.lng, lat: best.lat, span: best.span };
}

export function countryLabelPoints(countries: WorldCountry[], live: Set<string>, minSpan = 4): CountryLabel[] {
  return countries
    .map(countryLabelPoint)
    .filter((label) => live.has(label.code) || label.span >= minSpan)
    .sort((a, b) => b.span - a.span);
}

export function countryLabelCollection(countries: WorldCountry[], live: Set<string>) {
  return {
    type: "FeatureCollection" as const,
    features: countryLabelPoints(countries, live, 2.5).map((label) => ({
      type: "Feature" as const,
      properties: { code: label.code, name: label.name, live: live.has(label.code), rank: -label.span },
      geometry: { type: "Point" as const, coordinates: [label.lng, label.lat] },
    })),
  };
}
