import type { Place } from "@/types/domain";
import { dayTripFits } from "./feasibility";
import { deservesOvernight, isBaseEligible, isFullDay, isMajorExcursion, seasonFit } from "./metadata";
import type { InterpretedRequest, RegionCluster, SelectedRegion, TravelLookup } from "./types";

function baseScore(base: Place, cluster: RegionCluster, request: InterpretedRequest, travel: TravelLookup): number {
  const sights = cluster.places.filter((p) => p.slug !== base.slug);
  const reachable = sights.filter((p) => dayTripFits(base, p, travel, request, 7));
  const excursions = reachable.filter((place) => isMajorExcursion(place) || isFullDay(place));
  const avg =
    reachable.length === 0
      ? 180
      : reachable.reduce((sum, p) => sum + travel(base, p, request.mode).durationMin + travel(p, base, request.mode).durationMin, 0) /
        reachable.length;
  const excursionAvg =
    excursions.length === 0
      ? 0
      : excursions.reduce((sum, place) => sum + travel(base, place, request.mode).durationMin, 0) / excursions.length;
  const estimatePenalty = reachable.some((place) => travel(base, place, request.mode).verification === "estimate") ? 2 : 0;
  const villageBonus = base.settlementType === "village" && reachable.length >= 3 ? 6 : 0;
  const townWorth = deservesOvernight(base) ? 6 : base.settlementType === "city" ? 4 : 2;
  const hub = base.transitStop || base.accessMode === "transit" ? 8 : 0;
  const season = seasonFit(base, request.month) === "poor" ? -12 : 0;
  const gateway = request.arrival?.slug === base.slug || request.departure?.slug === base.slug ? 14 : 0;
  const beachBase = request.interests.includes("beach") && base.category === "beach" ? 16 : 0;
  const coverage = reachable.filter((place) => place.kind === "attraction").length;
  return reachable.length * 4 + coverage * 3 + excursions.length * 5 - avg / 6 - excursionAvg / 5 - estimatePenalty + villageBonus + townWorth + hub + season + gateway + beachBase;
}

export function rankBases(cluster: RegionCluster, request: InterpretedRequest, travel: TravelLookup): Place[] {
  const candidates = cluster.bases.length ? cluster.bases : cluster.places.filter(isBaseEligible);
  return [...candidates].sort(
    (a, b) => baseScore(b, cluster, request, travel) - baseScore(a, cluster, request, travel) || a.slug.localeCompare(b.slug),
  );
}

export function candidateBases(cluster: RegionCluster, request: InterpretedRequest, travel: TravelLookup): Place[] {
  return rankBases(cluster, request, travel).slice(0, 6);
}

export function chooseBase(cluster: RegionCluster, request: InterpretedRequest, travel: TravelLookup): Place {
  return rankBases(cluster, request, travel)[0];
}

export function allocateDays(regions: RegionCluster[], request: InterpretedRequest, travel: TravelLookup): SelectedRegion[] {
  if (regions.length === 0) return [];
  const bases = regions.map((cluster) => ({ cluster, base: chooseBase(cluster, request, travel) }));

  if (request.stayStyle === "one-base" || request.days <= 3) {
    const base = request.arrival && isBaseEligible(request.arrival) ? request.arrival : bases[0].base;
    return [{ cluster: bases[0].cluster, base, days: request.days }];
  }

  const weights = bases.map(({ cluster, base }) => {
    const city = base.settlementType === "city" ? 3 : 2;
    const beach = request.interests.includes("beach") && cluster.places.some((p) => p.category === "beach") ? 2 : 0;
    return Math.max(2, Math.min(city + beach, Math.ceil(cluster.places.length / 6) + beach));
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let remaining = request.days;
  const allocated = bases.map((item, i) => {
    const days = i === bases.length - 1 ? remaining : Math.max(1, Math.round((weights[i] / total) * request.days));
    remaining -= days;
    return { ...item, days };
  });

  if (remaining !== 0) allocated[0].days += remaining;
  for (const item of allocated) {
    if (item.days < 1) item.days = 1;
  }
  let sum = allocated.reduce((n, item) => n + item.days, 0);
  while (sum > request.days) {
    const richest = [...allocated].sort((a, b) => b.days - a.days)[0];
    if (richest.days <= 1) break;
    richest.days--;
    sum--;
  }
  while (sum < request.days) {
    allocated[0].days++;
    sum++;
  }

  if (request.arrival && allocated[0] && allocated[0].cluster.places.some((p) => p.slug === request.arrival!.slug)) {
    allocated[0].base = request.arrival;
  }

  // Island trips should not spend most nights in the arrival gateway when a beach base is available.
  if (request.countries.every((c) => c === "MV" || c === "SC" || c === "MU") && allocated.length > 1) {
    const beach = allocated.find((item) => item.base.category === "beach" || item.cluster.places.some((p) => p.category === "beach" && p.kind === "destination"));
    if (beach && allocated[0].days > 1) {
      const moved = allocated[0].days - 1;
      allocated[0].days = 1;
      beach.days += moved;
    }
  }

  if (request.days >= 6) {
    for (const item of allocated) {
      const needsDay = item.cluster.places.some(
        (place) =>
          place.kind === "attraction" &&
          place.editorialPriority === 1 &&
          isFullDay(place) &&
          dayTripFits(item.base, place, travel, request, 7),
      );
      if (!needsDay || item.days >= 3) continue;
      const donor = [...allocated]
        .filter((other) => other !== item && other.days > 1)
        .sort((a, b) => b.days - a.days || Number(b.base.slug === request.arrival?.slug) - Number(a.base.slug === request.arrival?.slug) || a.base.slug.localeCompare(b.base.slug))[0];
      if (!donor) continue;
      donor.days -= 1;
      item.days += 1;
    }
  }

  if (request.departure) {
    const last = allocated.at(-1)!;
    const hop = travel(last.base, request.departure, request.mode);
    if (hop.durationMin > 45 && request.days >= 4) {
      if (last.days > 1) last.days -= 1;
      else allocated.pop();
      const departureCluster = regions.find((r) => r.places.some((p) => p.slug === request.departure!.slug)) ?? last.cluster;
      allocated.push({ cluster: departureCluster, base: request.departure, days: 1 });
    }
  }

  return allocated;
}
