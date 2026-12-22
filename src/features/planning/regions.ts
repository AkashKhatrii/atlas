import type { Place } from "@/types/domain";
import { countryArchetypes, localConnectionMin, travelDayBudgetMin } from "./archetypes";
import { dayTripFits } from "./feasibility";
import { gatewayScore, isBaseEligible, isIslandCountry, isLargeCountry, seasonFit } from "./metadata";
import { primaryCanFillTrip, wantsAbuDhabiStay } from "./preferences";
import type { InterpretedRequest, RegionCluster, TravelLookup } from "./types";

function clusterId(place: Place): string {
  return `${place.countryCode}:${place.region}`;
}

export function buildRegions(places: Place[], countries: string[]): RegionCluster[] {
  const groups = new Map<string, Place[]>();
  for (const place of places) {
    if (!countries.includes(place.countryCode) || place.openData) continue;
    const id = clusterId(place);
    const list = groups.get(id) ?? [];
    list.push(place);
    groups.set(id, list);
  }

  const clusters = [...groups.entries()]
    .map(([id, members]) => {
      const bases = members.filter(isBaseEligible).sort((a, b) => a.slug.localeCompare(b.slug));
      const center =
        [...bases].sort((a, b) => gatewayScore(b) - gatewayScore(a) || a.slug.localeCompare(b.slug))[0] ?? members[0];
      return { id, countryCode: members[0].countryCode, name: members[0].region, places: members, bases, center };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const hosted = clusters.filter((cluster) => cluster.bases.length > 0);
  for (const orphan of clusters.filter((cluster) => cluster.bases.length === 0)) {
    const host = hosted
      .filter((cluster) => cluster.countryCode === orphan.countryCode)
      .sort((a, b) => {
        const da = Math.hypot(a.center.coordinates.lat - orphan.center.coordinates.lat, a.center.coordinates.lng - orphan.center.coordinates.lng);
        const db = Math.hypot(b.center.coordinates.lat - orphan.center.coordinates.lat, b.center.coordinates.lng - orphan.center.coordinates.lng);
        return da - db || a.id.localeCompare(b.id);
      })[0];
    if (!host) continue;
    host.places.push(...orphan.places);
    if (!host.name.includes(orphan.name)) host.name = `${host.name} / ${orphan.name}`;
  }

  return hosted;
}

export function mergeNearbyRegions(clusters: RegionCluster[], travel: TravelLookup, mode: InterpretedRequest["mode"]): RegionCluster[] {
  const merged: RegionCluster[] = [];
  for (const cluster of clusters) {
    const host = merged.find((other) => {
      if (other.countryCode !== cluster.countryCode) return false;
      const budget = localConnectionMin(mode, countryArchetypes(cluster.countryCode));
      return travel(other.center, cluster.center, mode).durationMin <= budget;
    });
    if (!host) {
      merged.push({ ...cluster, places: [...cluster.places], bases: [...cluster.bases] });
      continue;
    }
    host.places.push(...cluster.places);
    host.bases.push(...cluster.bases);
    host.name = `${host.name} / ${cluster.name}`;
  }
  return merged;
}

function regionScore(cluster: RegionCluster, request: InterpretedRequest): number {
  const interest = request.interests.length
    ? cluster.places.filter((p) => request.interests.includes(p.category)).length
    : 0;
  const season = cluster.places.filter((p) => seasonFit(p, request.month) === "best").length;
  const poor = cluster.places.filter((p) => seasonFit(p, request.month) === "poor").length;
  const flagship = cluster.places.filter((p) => p.editorialPriority === 1 && p.kind === "destination").length * 18;
  const beach = request.interests.includes("beach") && cluster.places.some((p) => p.category === "beach") ? 16 : 0;
  const mountains =
    request.interests.some((c) => c === "mountain" || c === "viewpoint") &&
    cluster.places.some((p) => p.category === "mountain" || p.category === "viewpoint")
      ? 20
      : 0;
  const definingCity = cluster.places.some((p) => p.kind === "destination" && p.settlementType === "city" && p.popularity >= 85) ? 14 : 0;
  return interest * 6 + season - poor * 3 + flagship + beach + mountains + definingCity + cluster.places.length;
}

function maxRegions(request: InterpretedRequest): number {
  if (request.stayStyle === "one-base" || request.days <= 3) return 1;
  const archetypes = request.countries.flatMap(countryArchetypes);
  if (request.countries.every(isIslandCountry)) return request.days >= 4 ? 2 : 1;
  const byStay = Math.max(1, Math.ceil(request.days / 2));
  const byCountry = request.countries.length + (archetypes.includes("large-multi-region") ? 1 : 2);
  return Math.min(5, byStay, Math.max(byCountry, request.countries.length));
}

function reachable(from: RegionCluster, to: RegionCluster, travel: TravelLookup, request: InterpretedRequest): boolean {
  const hop = travel(from.center, to.center, request.mode);
  const archetypes = [...countryArchetypes(from.countryCode), ...countryArchetypes(to.countryCode)];
  const budget = travelDayBudgetMin(request.pace, archetypes);
  if (hop.durationMin <= budget) return true;
  return request.days >= 7 && hop.durationMin <= budget * 2;
}

export function feasibleRegions(
  clusters: RegionCluster[],
  request: InterpretedRequest,
  travel: TravelLookup,
): RegionCluster[] {
  return clusters.filter((cluster) => {
    if (!request.countries.includes(cluster.countryCode)) return false;
    const base = cluster.bases[0] ?? cluster.center;
    return cluster.places.some((place) => place.slug === base.slug || dayTripFits(base, place, travel, request, 7));
  });
}

export function selectRegions(
  clusters: RegionCluster[],
  request: InterpretedRequest,
  travel: TravelLookup,
): { selected: RegionCluster[]; skippedCountries: string[] } {
  const ranked = [...clusters].sort((a, b) => regionScore(b, request) - regionScore(a, request) || a.id.localeCompare(b.id));
  const selected: RegionCluster[] = [];
  const skippedCountries: string[] = [];
  const limit = maxRegions(request);
  const daysPerCountry = Math.max(3, Math.floor(request.days / Math.max(1, request.countries.length)));
  const countryBudget = request.visitAllCountries
    ? request.countries.filter((_, i) => (i + 1) * 3 <= request.days + 1)
    : request.countries.slice(0, Math.max(1, Math.floor(request.days / 4)));

  const countriesToVisit = countryBudget.length ? countryBudget : request.countries.slice(0, 1);
  for (const code of request.countries) {
    if (!countriesToVisit.includes(code)) skippedCountries.push(code);
  }

  const arrivalRegion = request.arrival ? clusters.find((c) => c.places.some((p) => p.slug === request.arrival!.slug)) : undefined;
  if (arrivalRegion) selected.push(arrivalRegion);

  if (wantsAbuDhabiStay(request)) {
    const abuDhabi = clusters.find((cluster) => cluster.places.some((place) => place.slug === "abu-dhabi"));
    if (abuDhabi && !selected.includes(abuDhabi) && selected.length < limit) selected.push(abuDhabi);
  }

  const wantsCoast = request.interests.includes("beach") || (request.preferences ?? []).includes("beach") || request.countries.every(isIslandCountry);
  if (wantsCoast) {
    const beach = ranked.find(
      (c) =>
        countriesToVisit.includes(c.countryCode) &&
        c.places.some((p) => p.category === "beach" && seasonFit(p, request.month) !== "poor") &&
        !selected.includes(c),
    );
    if (beach && selected.length < limit) selected.push(beach);
  }

  for (const code of countriesToVisit) {
    if (selected.some((c) => c.countryCode === code)) continue;
    const best = ranked.find((c) => c.countryCode === code);
    if (best && selected.length < limit) selected.push(best);
  }

  for (const cluster of ranked) {
    if (selected.length >= limit) break;
    if (selected.includes(cluster) || !countriesToVisit.includes(cluster.countryCode)) continue;
    if (selected.length && !selected.some((other) => reachable(other, cluster, travel, request))) continue;
    if (wantsCoast && selected.some((c) => c.places.some((p) => p.category === "beach")) && cluster.places.some((p) => p.category === "beach")) {
      continue;
    }
    const nearby = selected.find((other) => dayTripFits(other.center, cluster.center, travel, request, 7));
    const addsCoverage = cluster.places.some((place) => place.kind === "attraction" || place.editorialPriority === 1);
    if (nearby && !addsCoverage) continue;
    if (request.days < 6 && selected.some((other) => other.countryCode === cluster.countryCode) && isLargeCountry(cluster.countryCode)) {
      const hop = travel(selected[0].center, cluster.center, request.mode);
      if (hop.durationMin > 180) continue;
    }
    if (
      request.days <= 6 &&
      request.countries.length === 1 &&
      primaryCanFillTrip(request.arrival ?? selected[0]?.center ?? cluster.center, request) &&
      !wantsAbuDhabiStay(request)
    ) {
      continue;
    }
    selected.push(cluster);
  }

  if (selected.length === 0 && ranked[0]) selected.push(ranked[0]);
  void daysPerCountry;
  return { selected, skippedCountries };
}

/**
 * Intercity hops of a few hours are normal in large countries.
 * Drop a region only when it creates an extra transfer that cannot fit in a day,
 * or when a beach trip detours inland and back out again.
 */
export function dropExtraLongHaul(
  regions: RegionCluster[],
  request: InterpretedRequest,
  travel: TravelLookup,
): RegionCluster[] {
  if (regions.length <= 2) return regions;
  const kept = [...regions];
  const beachNeeded = request.interests.includes("beach") || request.countries.every((c) => c === "MV" || c === "SC" || c === "MU");
  const dayLimit = travelDayBudgetMin(request.pace, request.countries.flatMap(countryArchetypes));
  const hop = (a: RegionCluster, b: RegionCluster) => travel(a.center, b.center, request.mode).durationMin;
  const impossibleHops = () => kept.slice(1).filter((region, i) => hop(kept[i], region) > dayLimit).length;

  while (kept.length > 2 && (impossibleHops() > 0 || beachNeeded)) {
    const droppable = kept
      .map((region, index) => ({ region, index }))
      .filter(({ region, index }) => {
        if (index === 0 || index === kept.length - 1) return false;
        if (request.arrival && region.places.some((p) => p.slug === request.arrival!.slug)) return false;
        const beachRegion = region.places.some((p) => p.category === "beach");
        if (beachNeeded && beachRegion) return false;
        const inbound = hop(kept[index - 1], region);
        const outbound = hop(region, kept[index + 1]);
        const direct = hop(kept[index - 1], kept[index + 1]);
        const detour = inbound + outbound > direct + 90 && inbound > 180 && outbound > 180;
        if (beachNeeded && !beachRegion && detour) return true;
        if (inbound <= dayLimit && outbound <= dayLimit) return false;
        const countriesLeft = new Set(kept.filter((_, i) => i !== index).map((r) => r.countryCode));
        if (!countriesLeft.has(region.countryCode) && request.visitAllCountries) return false;
        return true;
      })
      .sort((a, b) => regionScore(a.region, request) - regionScore(b.region, request) || a.region.id.localeCompare(b.region.id));
    if (!droppable.length) break;
    kept.splice(droppable[0].index, 1);
  }
  return kept;
}

export function sequenceRegions(
  regions: RegionCluster[],
  request: InterpretedRequest,
  travel: TravelLookup,
): RegionCluster[] {
  if (regions.length <= 1) return regions;
  const remaining = [...regions];
  const start =
    (request.arrival && remaining.find((r) => r.places.some((p) => p.slug === request.arrival!.slug))) ??
    remaining.find((r) => r.countryCode === request.countries[0]) ??
    remaining[0];
  const ordered = [start];
  remaining.splice(remaining.indexOf(start), 1);

  while (remaining.length) {
    const last = ordered.at(-1)!;
    remaining.sort((a, b) => {
      const da = travel(last.center, a.center, request.mode).durationMin;
      const db = travel(last.center, b.center, request.mode).durationMin;
      return da - db || a.id.localeCompare(b.id);
    });
    ordered.push(remaining.shift()!);
  }

  const cost = (path: RegionCluster[]) =>
    path.slice(1).reduce((sum, region, i) => sum + travel(path[i].center, region.center, request.mode).distanceKm, 0);
  const reversals = (path: RegionCluster[]) => {
    if (path.length < 3) return 0;
    const start = path[0].center.coordinates;
    const end = path.at(-1)!.center.coordinates;
    const axisLat = end.lat - start.lat;
    const axisLng = end.lng - start.lng;
    let count = 0;
    for (let i = 1; i < path.length - 1; i++) {
      const prev = path[i - 1].center.coordinates;
      const cur = path[i].center.coordinates;
      const next = path[i + 1].center.coordinates;
      const inbound = (cur.lat - prev.lat) * axisLat + (cur.lng - prev.lng) * axisLng;
      const outbound = (next.lat - cur.lat) * axisLat + (next.lng - cur.lng) * axisLng;
      if (inbound < 0 || outbound < 0) count++;
    }
    return count;
  };
  let improved = true;
  let passes = 0;
  while (improved && passes < 12) {
    improved = false;
    passes++;
    for (let i = 1; i < ordered.length - 1; i++) {
      for (let k = i + 1; k < ordered.length; k++) {
        const next = [...ordered.slice(0, i), ...ordered.slice(i, k + 1).reverse(), ...ordered.slice(k + 1)];
        if (request.arrival && next[0] !== ordered[0]) continue;
        const nextCost = cost(next);
        const curCost = cost(ordered);
        const nextRev = reversals(next);
        const curRev = reversals(ordered);
        const better =
          (nextRev < curRev && nextCost <= curCost + 80) ||
          (nextRev === curRev && nextCost + 1 < curCost);
        if (better) {
          ordered.splice(0, ordered.length, ...next);
          improved = true;
        }
      }
    }
  }

  return ordered;
}
