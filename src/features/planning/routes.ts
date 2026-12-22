import type { Place } from "@/types/domain";
import { travelDayBudgetMin, tripArchetypes } from "./archetypes";
import { rankBases } from "./bases";
import { deservesOvernight } from "./metadata";
import { clusterForBase, excursionClusters, overnightRegions, regionAsCluster } from "./relationships";
import type { InterpretedRequest, RegionCluster, SelectedRegion, TravelLookup } from "./types";

export interface RouteCandidate {
  bases: Place[];
  travelMin: number;
  backtracks: number;
  coverage: number;
  confidencePenalty: number;
  score: number;
}

function hopMin(from: Place, to: Place, travel: TravelLookup, mode: InterpretedRequest["mode"]): number {
  return travel(from, to, mode).durationMin;
}

function backtracks(path: Place[]): number {
  if (path.length < 3) return 0;
  let count = 0;
  for (let i = 1; i < path.length - 1; i++) {
    const prev = path[i - 1].coordinates;
    const cur = path[i].coordinates;
    const next = path[i + 1].coordinates;
    const inboundLat = cur.lat - prev.lat;
    const inboundLng = cur.lng - prev.lng;
    const outboundLat = next.lat - cur.lat;
    const outboundLng = next.lng - cur.lng;
    if (inboundLat * outboundLat + inboundLng * outboundLng < 0) count++;
  }
  return count;
}

export function candidateRouteBases(places: Place[], request: InterpretedRequest, travel: TravelLookup): Place[] {
  const regions = overnightRegions(places, travel, request);
  const chosen: Place[] = [];
  for (const region of regions) {
    const ranked = rankBases(regionAsCluster(region), request, travel);
    for (const base of ranked.slice(0, 2)) {
      if (!chosen.some((place) => place.slug === base.slug)) chosen.push(base);
    }
  }
  for (const required of [request.arrival, request.departure]) {
    if (required && !chosen.some((place) => place.slug === required.slug)) chosen.push(required);
  }
  return chosen;
}

export function scoreRoute(path: Place[], places: Place[], request: InterpretedRequest, travel: TravelLookup): RouteCandidate {
  const clusters = excursionClusters(places, travel, request);
  const covered = new Set<string>();
  for (const base of path) {
    for (const cluster of clusterForBase(base, clusters, travel, request)) covered.add(cluster.id);
  }
  const overnightCovered = path.filter((base) => deservesOvernight(base) || base.slug === request.arrival?.slug).length;
  const iconic = path.filter((base) => base.editorialPriority === 1).length;
  let travelMin = 0;
  let confidencePenalty = 0;
  for (let i = 1; i < path.length; i++) {
    const hop = travel(path[i - 1], path[i], request.mode);
    travelMin += hop.durationMin;
    if (hop.verification === "estimate") confidencePenalty += 3;
    else if (hop.verification === "cached") confidencePenalty += 1;
  }
  const reversals = backtracks(path);
  const departure = request.departure ?? (request.days >= 6 ? request.arrival : null);
  const endGap = departure ? hopMin(path.at(-1)!, departure, travel, request.mode) : 0;
  const uniqueRegions = new Set(path.map((base) => base.region)).size;
  const score =
    covered.size * 7 +
    overnightCovered * 6 +
    iconic * 5 +
    uniqueRegions * 3 -
    travelMin / 40 -
    reversals * 12 -
    confidencePenalty -
    endGap / 10 -
    Math.max(0, path.length - Math.ceil(request.days / 2)) * 8;
  return { bases: path, travelMin, backtracks: reversals, coverage: covered.size, confidencePenalty, score };
}

function corridorInserts(path: Place[], places: Place[], request: InterpretedRequest, travel: TravelLookup): Place[][] {
  if (path.length < 2) return [];
  const extras: Place[][] = [];
  const towns = places.filter((place) => place.kind === "destination" && !place.openData && !path.some((base) => base.slug === place.slug));
  for (let i = 0; i < path.length - 1; i++) {
    const from = path[i];
    const to = path[i + 1];
    const stop = towns
      .filter((place) => {
        const via = hopMin(from, place, travel, request.mode) + hopMin(place, to, travel, request.mode);
        const direct = hopMin(from, to, travel, request.mode);
        return deservesOvernight(place) && via <= direct * 1.35 + 20 && hopMin(from, place, travel, request.mode) >= 25;
      })
      .sort((a, b) => hopMin(from, a, travel, request.mode) - hopMin(from, b, travel, request.mode) || a.slug.localeCompare(b.slug))[0];
    if (!stop) continue;
    extras.push([...path.slice(0, i + 1), stop, ...path.slice(i + 1)]);
  }
  return extras;
}

export function generateRoutes(places: Place[], request: InterpretedRequest, travel: TravelLookup): RouteCandidate[] {
  const regions = overnightRegions(places, travel, request);
  if (!regions.length) return [];
  const startRegion =
    (request.arrival && regions.find((region) => region.bases.some((base) => base.slug === request.arrival!.slug))) ?? regions[0];
  const start = request.arrival && startRegion.bases.some((base) => base.slug === request.arrival!.slug) ? request.arrival : rankBases(regionAsCluster(startRegion), request, travel)[0];
  const budget = travelDayBudgetMin(request.pace, tripArchetypes(request.countries));
  const maxBases =
    request.stayStyle === "one-base" || request.days <= 3
      ? 1
      : request.days <= 4
        ? request.countries.every((code) => code === "MV" || code === "SC" || code === "MU")
          ? 2
          : 1
        : request.interests.includes("beach")
          ? 3
          : request.stayStyle === "few-bases"
            ? Math.min(4, Math.max(2, Math.floor(request.days / 2)))
            : Math.min(5, Math.max(2, Math.floor(request.days / 2)));

  const regionPathKey = (path: Place[]) =>
    path
      .map((base) => regions.find((region) => region.bases.some((item) => item.slug === base.slug))?.id ?? base.slug)
      .join(">");

  let beam: Place[][] = [[start]];
  const finished: Place[][] = [[start]];

  for (let depth = 1; depth < maxBases; depth++) {
    const nextBeam: Place[][] = [];
    for (const path of beam) {
      const lastRegion = regions.find((region) => region.bases.some((base) => base.slug === path.at(-1)!.slug));
      for (const region of regions) {
        if (lastRegion && region.id === lastRegion.id) continue;
        if (path.some((base) => region.bases.some((item) => item.slug === base.slug))) continue;
        if (request.interests.includes("beach") && !region.places.some((place) => place.category === "beach") && path.length >= 1 && region.bases.every((base) => base.slug !== request.arrival?.slug)) continue;
        const base = rankBases(regionAsCluster(region), request, travel)[0];
        if (!base) continue;
        const hop = hopMin(path.at(-1)!, base, travel, request.mode);
        if (hop > budget) continue;
        nextBeam.push([...path, base]);
      }
    }
    const scored = nextBeam
      .map((path) => ({ path, score: scoreRoute(path, places, request, travel).score, key: path.map((place) => place.slug).join() }))
      .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
    const unique: Place[][] = [];
    const seen = new Set<string>();
    for (const { path } of scored) {
      const key = regionPathKey(path);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(path);
      if (unique.length >= 12) break;
    }
    beam = unique;
    finished.push(...beam);
    if (!beam.length) break;
  }

  const withCorridors = finished.flatMap((path) => [path, ...corridorInserts(path, places, request, travel).filter((candidate) => candidate.length <= maxBases)]);
  const unique = new Map<string, RouteCandidate>();
  for (const path of withCorridors) {
    const key = path.map((place) => place.slug).join(">");
    if (!unique.has(key)) unique.set(key, scoreRoute(path, places, request, travel));
  }
  const ranked = [...unique.values()].sort(
    (a, b) => b.score - a.score || a.bases.map((place) => place.slug).join().localeCompare(b.bases.map((place) => place.slug).join()),
  );
  const chosen = ranked.slice(0, 12);
  const clusters = excursionClusters(places, travel, request).filter((cluster) => cluster.major || deservesOvernight(cluster.anchor));
  for (const cluster of clusters) {
    if (chosen.some((route) => route.bases.some((base) => clusterForBase(base, [cluster], travel, request).length))) continue;
    const extra = ranked.find((route) => route.bases.some((base) => clusterForBase(base, [cluster], travel, request).length));
    if (extra) chosen.push(extra);
  }
  return chosen;
}

export function regionsForRoute(route: Place[], clusters: RegionCluster[], request: InterpretedRequest, travel: TravelLookup): SelectedRegion[] {
  const overnight = clusters;
  const collapsed: Place[] = [];
  for (const base of route) {
    const region = overnight.find((item) => item.bases.some((candidate) => candidate.slug === base.slug) || item.places.some((place) => place.slug === base.slug));
    const previous = collapsed.at(-1);
    const previousRegion = previous
      ? overnight.find((item) => item.bases.some((candidate) => candidate.slug === previous.slug) || item.places.some((place) => place.slug === previous.slug))
      : undefined;
    if (region && previousRegion && region.id === previousRegion.id) continue;
    collapsed.push(base);
  }
  const allocated = collapsed.map((base) => {
    const cluster =
      overnight.find((item) => item.bases.some((candidate) => candidate.slug === base.slug) || item.places.some((place) => place.slug === base.slug)) ?? {
        id: `${base.countryCode}:${base.region}`,
        countryCode: base.countryCode,
        name: base.region,
        places: [base],
        bases: [base],
        center: base,
      };
    const minDays = (base.recommendedDuration?.minHours ?? 0) >= 48 && request.days >= 7 ? 2 : 1;
    return { cluster, base, days: minDays };
  });

  let sum = allocated.reduce((n, item) => n + item.days, 0);
  while (sum > request.days) {
    const richest = [...allocated].sort((a, b) => b.days - a.days || a.base.slug.localeCompare(b.base.slug))[0];
    if (richest.days <= 1) break;
    richest.days--;
    sum--;
  }
  while (sum < request.days) {
    const needy = [...allocated].sort((a, b) => {
      const aNeed = (a.base.recommendedDuration?.minHours ?? 24) / 24 - a.days;
      const bNeed = (b.base.recommendedDuration?.minHours ?? 24) / 24 - b.days;
      const significant = (region: SelectedRegion) => region.cluster.places.filter((place) => place.editorialPriority === 1 && place.kind === "destination").length;
      const aCover = significant(a) - a.days;
      const bCover = significant(b) - b.days;
      const aArrival = a.base.slug === request.arrival?.slug && a.days < 2 && request.days >= 6 ? 0 : 0;
      const bArrival = b.base.slug === request.arrival?.slug && b.days < 2 && request.days >= 6 ? 0 : 0;
      return bCover - aCover || bNeed - aNeed || bArrival - aArrival || a.base.slug.localeCompare(b.base.slug);
    })[0];
    needy.days++;
    sum++;
  }
  if (request.departure && allocated.length) {
    const last = allocated.at(-1)!;
    const hop = travel(last.base, request.departure, request.mode).durationMin;
    if (hop > 45 && request.days >= 4) {
      if (last.days > 1) last.days -= 1;
      else allocated.pop();
      const departureCluster = overnight.find((cluster) => cluster.places.some((place) => place.slug === request.departure!.slug)) ?? last.cluster;
      allocated.push({ cluster: departureCluster, base: request.departure, days: 1 });
    }
  }
  return allocated;
}

