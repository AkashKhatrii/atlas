import type { WorldCountry } from "./pick-country";

/** Inverse of `spherePointToLngLat`: +Z is ±180°, −Z is 0°, +Y is north. */
export function lngLatToSphere(lng: number, lat: number, r: number): [number, number, number] {
  const latR = (lat * Math.PI) / 180;
  const lngR = (lng * Math.PI) / 180;
  const clat = Math.cos(latR);
  return [-r * clat * Math.sin(lngR), r * Math.sin(latR), -r * clat * Math.cos(lngR)];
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
