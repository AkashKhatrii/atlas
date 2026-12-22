import type { MapRoute, MapTripStop } from "@/components/map/types";
import type { Vehicle } from "@/features/routing/vehicle";
import { haversineKm, schematicArc } from "@/lib/geo";
import type { LngLat } from "@/types/domain";

export interface PlaybackVisit {
  kind: "visit";
  stopId: string;
  slug: string;
  name: string;
  dayIndex: number;
  order: number;
  coordinates: LngLat;
}

export interface PlaybackTravel {
  kind: "travel";
  fromSlug: string;
  toSlug: string;
  fromName: string;
  toName: string;
  dayIndex: number;
  vehicle: Vehicle;
  durationMin: number;
  geometry: [number, number][];
  estimated: boolean;
  legKeys: string[];
  lengthKm: number;
}

export type PlaybackScene = PlaybackVisit | PlaybackTravel;

/** Visit each stop in itinerary order, with a travel scene on the route between consecutive stops. */
export function buildPlaybackScenes(stops: MapTripStop[], routes: MapRoute[]): PlaybackScene[] {
  const scenes: PlaybackScene[] = [];
  stops.forEach((stop, index) => {
    scenes.push({
      kind: "visit",
      stopId: stop.id,
      slug: stop.slug,
      name: stop.name,
      dayIndex: stop.dayIndex,
      order: stop.order,
      coordinates: stop.coordinates,
    });
    const next = stops[index + 1];
    if (!next) return;
    const hop = routesForHop(stop, next, routes);
    const geometry = hop.length > 0 ? joinPaths(hop.map(traceRoute)) : schematicArc(stop.coordinates, next.coordinates);
    const primary = hop[0];
    scenes.push({
      kind: "travel",
      fromSlug: stop.slug,
      toSlug: next.slug,
      fromName: stop.name,
      toName: next.name,
      dayIndex: next.dayIndex,
      vehicle: primary?.vehicle ?? "transit",
      durationMin: hop.reduce((sum, route) => sum + route.durationMin, 0),
      geometry,
      estimated: hop.length === 0 || hop.some((route) => route.verification === "demo"),
      legKeys: hop.map((route) => route.legKey),
      lengthKm: legLengthKm(geometry),
    });
  });
  return scenes;
}

const CONNECTOR_KM = 0.15;

function asPoint(point: [number, number]): LngLat {
  return { lng: point[0], lat: point[1] };
}

/** Exact leg keys only. A slug like "dubai" must not match "dubai-mall". */
export function routesForHop(from: MapTripStop, to: MapTripStop, routes: MapRoute[]): MapRoute[] {
  const direct = routes.find((route) => route.legKey === `${from.slug}>${to.slug}`);
  if (direct) return [direct];
  const prefix = `${from.slug}>`;
  for (const first of routes) {
    if (!first.legKey.startsWith(prefix)) continue;
    const via = first.legKey.slice(prefix.length);
    const second = routes.find((route) => route.legKey === `${via}>${to.slug}`);
    if (second) return [first, second];
  }
  return [];
}

/** Face the line toward the stop it leaves, then join the drawn connectors from pin to line. */
export function traceRoute(route: MapRoute): [number, number][] {
  const from = route.from;
  const to = route.to;
  let line = route.geometry.length >= 2 ? route.geometry : [];
  if (from && to && line.length >= 2) {
    const start = asPoint(line[0]);
    const end = asPoint(line[line.length - 1]);
    const forward = haversineKm(from, start) + haversineKm(to, end);
    const backward = haversineKm(from, end) + haversineKm(to, start);
    if (backward + 0.05 < forward) line = [...line].reverse();
  }
  const path = [...line];
  if (from && (path.length === 0 || haversineKm(from, asPoint(path[0])) > CONNECTOR_KM)) {
    path.unshift([from.lng, from.lat]);
  }
  if (to && (path.length === 0 || haversineKm(to, asPoint(path[path.length - 1])) > CONNECTOR_KM)) {
    path.push([to.lng, to.lat]);
  }
  return path;
}

function joinPaths(paths: [number, number][][]): [number, number][] {
  const joined: [number, number][] = [];
  for (const path of paths) {
    for (const point of path) {
      const prev = joined[joined.length - 1];
      if (prev && prev[0] === point[0] && prev[1] === point[1]) continue;
      joined.push(point);
    }
  }
  return joined;
}

export const VISIT_MS = 6200;
export const PHOTO_MS = 2200;

export function legLengthKm(geometry: [number, number][]): number {
  let km = 0;
  for (let i = 1; i < geometry.length; i++) {
    km += haversineKm(
      { lng: geometry[i - 1][0], lat: geometry[i - 1][1] },
      { lng: geometry[i][0], lat: geometry[i][1] },
    );
  }
  return km;
}

/** Close enough that a short hop between nearby stops is a visible journey, not a flicker. */
export function travelMaxZoom(km: number): number {
  if (km < 1.2) return 15.2;
  if (km < 4) return 14.2;
  if (km < 12) return 13.1;
  if (km < 30) return 11.7;
  return 10.4;
}

export function visitZoom(): number {
  return 13.6;
}

/** Zoom while the camera rides with the vehicle, so the destination can enter the view as it approaches. */
export function followZoom(km: number): number {
  if (km < 1.5) return 15;
  if (km < 6) return 13.8;
  if (km < 20) return 12.4;
  if (km < 60) return 11.2;
  return 10.2;
}

export function travelMs(scene: PlaybackTravel, reducedMotion: boolean): number {
  if (reducedMotion) return 700;
  if (scene.lengthKm < 1.5) return 3800;
  const byDuration = scene.durationMin > 0 ? scene.durationMin * 42 : 5200;
  return Math.min(9800, Math.max(4600, byDuration));
}
