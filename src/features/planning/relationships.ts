import { haversineKm } from "@/lib/geo";
import type { Place } from "@/types/domain";
import { countryArchetypes, localConnectionMin } from "./archetypes";
import { dayTripFits } from "./feasibility";
import { deservesOvernight, isBaseEligible, isFullDay, isMajorExcursion, isWeatherSensitive } from "./metadata";
import type { InterpretedRequest, RegionCluster, TravelLookup } from "./types";

const LOCAL_HOP_MAX_KM = 100;

export interface ExcursionCluster {
  id: string;
  anchor: Place;
  members: Place[];
  major: boolean;
  weatherSensitive: boolean;
}

export interface OvernightRegion {
  id: string;
  countryCode: string;
  name: string;
  bases: Place[];
  places: Place[];
  center: Place;
}

export function isOvernightBase(place: Place): boolean {
  return isBaseEligible(place);
}

export function isSightseeingStop(place: Place): boolean {
  return !place.openData && !/airport/i.test(place.slug) && !/airport/i.test(place.name);
}

export function localHopMin(place: Place, request: InterpretedRequest): number {
  return localConnectionMin(request.mode, countryArchetypes(place.countryCode));
}

export function isLocalHop(from: Place, to: Place, travel: TravelLookup, request: InterpretedRequest): boolean {
  if (from.slug === to.slug) return true;
  // No local hop (under an hour) spans this far, so skip the estimate.
  if (haversineKm(from.coordinates, to.coordinates) > LOCAL_HOP_MAX_KM) return false;
  return travel(from, to, request.mode).durationMin <= localHopMin(from, request);
}

/** Places that belong with an anchor: children, the parent town, and close neighbours. */
export function relatedPlaces(anchor: Place, places: Place[], travel: TravelLookup, request: InterpretedRequest): Place[] {
  const local = localHopMin(anchor, request);
  return places.filter((place) => {
    if (place.slug === anchor.slug || place.countryCode !== anchor.countryCode || !isSightseeingStop(place)) return false;
    if (place.parentSlug === anchor.slug || anchor.parentSlug === place.slug) return true;
    if (place.parentSlug && place.parentSlug === anchor.parentSlug) return true;
    return travel(anchor, place, request.mode).durationMin <= local;
  });
}

const clusterCache = new WeakMap<Place[], WeakMap<TravelLookup, WeakMap<InterpretedRequest, ExcursionCluster[]>>>();

/** Cached per planning run: the same places, travel lookup and request always give the same clusters. */
export function excursionClusters(places: Place[], travel: TravelLookup, request: InterpretedRequest): ExcursionCluster[] {
  let byTravel = clusterCache.get(places);
  if (!byTravel) clusterCache.set(places, (byTravel = new WeakMap()));
  let byRequest = byTravel.get(travel);
  if (!byRequest) byTravel.set(travel, (byRequest = new WeakMap()));
  let clusters = byRequest.get(request);
  if (!clusters) byRequest.set(request, (clusters = buildExcursionClusters(places, travel, request)));
  return clusters;
}

function buildExcursionClusters(places: Place[], travel: TravelLookup, request: InterpretedRequest): ExcursionCluster[] {
  const curated = places.filter(isSightseeingStop);
  const destinations = curated.filter((place) => place.kind === "destination").sort((a, b) => a.slug.localeCompare(b.slug));
  const claimed = new Set<string>();
  const clusters: ExcursionCluster[] = [];

  for (const anchor of destinations) {
    const children = curated.filter((place) => place.parentSlug === anchor.slug);
    const nearby = curated.filter((place) => {
      if (place.slug === anchor.slug || place.kind !== "attraction" || place.parentSlug || claimed.has(place.slug)) return false;
      return isLocalHop(anchor, place, travel, request);
    });
    const members = [anchor, ...children, ...nearby].filter((place, index, list) => list.findIndex((item) => item.slug === place.slug) === index);
    for (const member of members) claimed.add(member.slug);
    clusters.push({
      id: anchor.slug,
      anchor,
      members,
      major: members.some((place) => isMajorExcursion(place) || (isFullDay(place) && place.kind === "attraction")),
      weatherSensitive: members.some((place) => isWeatherSensitive(place)),
    });
  }

  for (const place of curated.filter((item) => item.kind === "attraction" && !claimed.has(item.slug)).sort((a, b) => a.slug.localeCompare(b.slug))) {
    clusters.push({
      id: place.slug,
      anchor: place,
      members: [place],
      major: isMajorExcursion(place) || isFullDay(place),
      weatherSensitive: isWeatherSensitive(place),
    });
  }

  return clusters;
}

export function overnightRegions(places: Place[], travel: TravelLookup, request: InterpretedRequest): OvernightRegion[] {
  const destinations = places.filter((place) => place.countryCode && request.countries.includes(place.countryCode) && isOvernightBase(place));
  const seeds = destinations.filter((place) => deservesOvernight(place) || place.slug === request.arrival?.slug || place.slug === request.departure?.slug);
  const regions: OvernightRegion[] = [];

  for (const seed of [...seeds].sort((a, b) => a.slug.localeCompare(b.slug))) {
    const host = regions.find((region) => region.countryCode === seed.countryCode && region.bases.some((base) => isLocalHop(base, seed, travel, request)));
    if (host) {
      host.bases.push(seed);
      continue;
    }
    regions.push({
      id: `${seed.countryCode}:${seed.slug}`,
      countryCode: seed.countryCode,
      name: seed.region,
      bases: [seed],
      places: [seed],
      center: seed,
    });
  }

  for (const region of regions) {
    const nearby = places.filter((place) => {
      if (place.countryCode !== region.countryCode || !isSightseeingStop(place)) return false;
      if (region.bases.some((base) => base.slug === place.slug)) return true;
      if (place.parentSlug && region.bases.some((base) => base.slug === place.parentSlug)) return true;
      if (place.parentSlug) {
        const parent = places.find((item) => item.slug === place.parentSlug);
        if (parent && region.bases.some((base) => isLocalHop(base, parent, travel, request))) return true;
      }
      return region.bases.some((base) => isLocalHop(base, place, travel, request));
    });
    region.places = [...new Map(nearby.map((place) => [place.slug, place])).values()];
    region.bases.sort((a, b) => a.slug.localeCompare(b.slug));
    region.center =
      [...region.bases].sort((a, b) => Number(deservesOvernight(b)) - Number(deservesOvernight(a)) || b.popularity - a.popularity || a.slug.localeCompare(b.slug))[0] ??
      region.bases[0];
    region.id = `${region.countryCode}:${region.center.slug}`;
    region.name = region.center.region;
  }

  return regions.sort((a, b) => a.id.localeCompare(b.id));
}

export function regionAsCluster(region: OvernightRegion): RegionCluster {
  return {
    id: region.id,
    countryCode: region.countryCode,
    name: region.name,
    places: region.places,
    bases: region.bases,
    center: region.center,
  };
}

export function clusterForBase(base: Place, clusters: ExcursionCluster[], travel: TravelLookup, request: InterpretedRequest): ExcursionCluster[] {
  return clusters.filter((cluster) => {
    if (cluster.members.some((place) => place.slug === base.slug)) return true;
    if (deservesOvernight(cluster.anchor) && !isLocalHop(base, cluster.anchor, travel, request)) return false;
    return cluster.members.some((place) => dayTripFits(base, place, travel, request, 8) || place.slug === base.slug);
  });
}

export function canCombine(a: Place, b: Place, travel: TravelLookup, request: InterpretedRequest): boolean {
  if (isFullDay(a) || isFullDay(b) || isMajorExcursion(a) || isMajorExcursion(b)) return false;
  if (a.parentSlug && a.parentSlug === b.parentSlug) return true;
  if (a.parentSlug === b.slug || b.parentSlug === a.slug) return true;
  const hop = travel(a, b, request.mode);
  const reverse = travel(b, a, request.mode);
  return hop.durationMin + reverse.durationMin <= localHopMin(a, request) * 2 && hop.transfers <= 1;
}

export function liesOnCorridor(from: Place, stop: Place, to: Place, travel: TravelLookup, mode: InterpretedRequest["mode"]): boolean {
  const direct = travel(from, to, mode).durationMin;
  const via = travel(from, stop, mode).durationMin + travel(stop, to, mode).durationMin;
  return via <= direct * 1.35 + 20;
}

export function parentBase(place: Place, places: Place[]): Place | null {
  if (!place.parentSlug) return place.kind === "destination" ? place : null;
  return places.find((item) => item.slug === place.parentSlug) ?? null;
}
