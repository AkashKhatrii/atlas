import type { LngLat } from "@/types/domain";

const EARTH_RADIUS_KM = 6371.0088;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Great-circle distance in kilometres. */
export function haversineKm(a: LngLat, b: LngLat): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial compass heading in degrees (0 = north) from `from` toward `to`. */
export function bearingDegrees(from: LngLat, to: LngLat): number {
  const φ1 = toRad(from.lat);
  const φ2 = toRad(to.lat);
  const Δλ = toRad(to.lng - from.lng);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * A gently curved line between two points. Used only for demo routes so they
 * read as schematic connections rather than real road or rail alignments.
 */
export function schematicArc(a: LngLat, b: LngLat, segments = 24, bend = 0.12): [number, number][] {
  const mid = { lng: (a.lng + b.lng) / 2, lat: (a.lat + b.lat) / 2 };
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const ctrl = { lng: mid.lng - dy * bend, lat: mid.lat + dx * bend };
  const pts: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    pts.push([u * u * a.lng + 2 * u * t * ctrl.lng + t * t * b.lng, u * u * a.lat + 2 * u * t * ctrl.lat + t * t * b.lat]);
  }
  return pts;
}

/** Point and heading a fraction `t` (0–1) of the way along a `[lng, lat]` line. */
export function pointAlong(geometry: [number, number][], t: number): { lng: number; lat: number; bearing: number } {
  if (geometry.length === 0) return { lng: 0, lat: 0, bearing: 0 };
  if (geometry.length === 1) return { lng: geometry[0][0], lat: geometry[0][1], bearing: 0 };
  const clamped = Math.min(1, Math.max(0, t));
  const legs = geometry.slice(1).map((point, i) =>
    haversineKm({ lng: geometry[i][0], lat: geometry[i][1] }, { lng: point[0], lat: point[1] }),
  );
  const total = legs.reduce((sum, km) => sum + km, 0);
  if (total === 0) return { lng: geometry[0][0], lat: geometry[0][1], bearing: 0 };
  let remain = clamped * total;
  for (let i = 0; i < legs.length; i++) {
    if (remain > legs[i] && i < legs.length - 1) {
      remain -= legs[i];
      continue;
    }
    const from = { lng: geometry[i][0], lat: geometry[i][1] };
    const to = { lng: geometry[i + 1][0], lat: geometry[i + 1][1] };
    const f = legs[i] === 0 ? 0 : remain / legs[i];
    return {
      lng: from.lng + (to.lng - from.lng) * f,
      lat: from.lat + (to.lat - from.lat) * f,
      bearing: bearingDegrees(from, to),
    };
  }
  const last = geometry.at(-1)!;
  const prev = geometry.at(-2)!;
  return { lng: last[0], lat: last[1], bearing: bearingDegrees({ lng: prev[0], lat: prev[1] }, { lng: last[0], lat: last[1] }) };
}

export function boundsOf(points: LngLat[]): [[number, number], [number, number]] | null {
  if (points.length === 0) return null;
  let minLng = Infinity,
    minLat = Infinity,
    maxLng = -Infinity,
    maxLat = -Infinity;
  for (const p of points) {
    minLng = Math.min(minLng, p.lng);
    minLat = Math.min(minLat, p.lat);
    maxLng = Math.max(maxLng, p.lng);
    maxLat = Math.max(maxLat, p.lat);
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

export type BBox = [west: number, south: number, east: number, north: number];

/** Margin kept around a country's curated places when framing it. */
const FRAME_MARGIN_DEG = 1.5;

/**
 * The part of a country worth framing: its bounding box, clipped to its curated
 * places plus a margin. Keeps far-flung islands (the Azores, the Canaries) from
 * shrinking the mainland to a dot; a country without places keeps its full box.
 */
export function countryFrame(bbox: BBox, places: LngLat[]): BBox {
  const b = boundsOf(places);
  if (!b) return bbox;
  const [[w, s], [e, n]] = b;
  return [
    Math.max(bbox[0], w - FRAME_MARGIN_DEG),
    Math.max(bbox[1], s - FRAME_MARGIN_DEG),
    Math.min(bbox[2], e + FRAME_MARGIN_DEG),
    Math.min(bbox[3], n + FRAME_MARGIN_DEG),
  ];
}

/** Zoom (512 px tiles) at which `bbox` fits a typical desktop map of `width` × `height` px, rounded down to 0.1. */
export function zoomToFit([w, s, e, n]: BBox, width = 1000, height = 700): number {
  const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + toRad(lat) / 2));
  const lngZoom = Math.log2((width * 360) / (512 * Math.max(e - w, 1e-6)));
  const latZoom = Math.log2((height * 2 * Math.PI) / (512 * Math.max(mercatorY(n) - mercatorY(s), 1e-6)));
  return Math.floor(Math.min(lngZoom, latZoom) * 10) / 10;
}

/** Decodes a Google encoded polyline (precision 5) into [lng, lat] pairs. */
export function decodePolyline(encoded: string, precision = 5): [number, number][] {
  const factor = 10 ** precision;
  const coords: [number, number][] = [];
  let index = 0,
    lat = 0,
    lng = 0;
  while (index < encoded.length) {
    for (const axis of [0, 1] as const) {
      let result = 0,
        shift = 0,
        byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    coords.push([lng / factor, lat / factor]);
  }
  return coords;
}

export { toDeg };
