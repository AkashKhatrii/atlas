import { addStop, createTrip, setStay, updateDayInstructions, updateDayNote } from "@/features/itineraries/operations";
import { annotateTrip } from "./annotate";
import { toTripValidation, VALIDATION_STATUS_LABEL } from "./assessment";
import type { Trip } from "@/features/itineraries/types";
import type { Place } from "@/types/domain";
import { meaningfulDaysPerCountry, tripArchetypes } from "./archetypes";
import { allocateDays, candidateBases } from "./bases";
import { buildDays } from "./days";
import { interpretRequest, interpretRequestForCountries } from "./interpret";
import { buildRegions, dropExtraLongHaul, feasibleRegions, mergeNearbyRegions, selectRegions, sequenceRegions } from "./regions";
import { buildCoverageDiagnostic } from "./diagnostic";
import { overnightRegions, regionAsCluster } from "./relationships";
import { primaryCanFillTrip, wantsAbuDhabiStay } from "./preferences";
import { destinationSignificance } from "./significance";
import { generateRoutes, regionsForRoute } from "./routes";
import { createTravelLookup } from "./travel";
import type { PlannedTrip, QualityReport, SelectedRegion, TravelLookup, TripRequest } from "./types";

import { validatePlan } from "./validate";

export interface PlanResult {
  trip: Trip;
  warnings: string[];
  assumptions: string[];
  quality: QualityReport;
  plan: PlannedTrip;
}

function draftName(countryNames: string[], days: number, month: number | null): string {
  const where = countryNames.length > 2 ? `${countryNames.slice(0, -1).join(", ")} & ${countryNames.at(-1)}` : countryNames.join(" & ");
  if (month !== null) {
    const monthName = new Date(Date.UTC(2000, month - 1, 1)).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
    return `${where} in ${monthName}`;
  }
  return `${where} · ${days} days`;
}

function toTrip(plan: PlannedTrip, request: TripRequest, countryNames: Record<string, string>): Trip {
  let trip = createTrip({
    name: request.name?.trim() || draftName(plan.request.countries.map((c) => countryNames[c] ?? c), plan.request.days, plan.request.month),
    startDate: request.startDate,
    travelers: request.travelers,
    defaultMode: request.mode,
    dayCount: plan.request.days,
  });
  if (plan.request.arrival) trip = { ...trip, arrivalSlug: plan.request.arrival.slug };
  if (plan.request.departure) trip = { ...trip, departureSlug: plan.request.departure.slug };

  plan.days.forEach((day, i) => {
    for (const stop of day.stops) trip = addStop(trip, stop.slug, trip.days[i].id);
    trip = updateDayNote(trip, trip.days[i].id, day.note);
    if (day.stay) trip = setStay(trip, trip.days[i].id, day.stay.slug);
  });
  // The day timeline plans around these; the traveller can edit them like any day instruction.
  if (plan.days.length > 1 && request.arrivalTime) trip = updateDayInstructions(trip, trip.days[0].id, `Arriving at ${request.arrivalTime}.`);
  if (plan.days.length > 1 && request.departureTime) trip = updateDayInstructions(trip, trip.days.at(-1)!.id, `Leaving at ${request.departureTime}.`);

  const bases = [...new Set(plan.regions.map((r) => `${r.base.name} (${r.days} day${r.days > 1 ? "s" : ""})`))];
  const why = plan.regions
    .map((region) => `${region.base.name} for ${region.cluster.name}`)
    .join("; ");
  const attention = plan.quality.issues.filter((i) => i.severity === "critical" || i.severity === "high").length;
  trip = {
    ...trip,
    validation: toTripValidation(plan.quality),
    notes: [
      "Draft from your Plan a trip answers.",
      `Route: ${bases.join(" → ")}.`,
      `Overnight bases: ${why}.`,
      `Validation: ${VALIDATION_STATUS_LABEL[plan.quality.status]} (quality score ${plan.quality.score}/100${attention ? `, ${attention} issue${attention === 1 ? "" : "s"} to review` : ""}).`,
      `About ${plan.quality.totalTravelMin} min of travel (${plan.quality.transportConfidence === "timetable" ? "timetable" : plan.quality.transportConfidence === "provider" ? "live route estimate" : plan.quality.transportConfidence === "cached" ? "cached route" : "estimate"}) and ${plan.quality.stayChanges} accommodation change${plan.quality.stayChanges === 1 ? "" : "s"}.`,
      ...plan.assumptions,
      "Travel times are labelled as timetable, live route estimate, cached route, or geographic estimate. An estimate is not a timetable.",
    ].join(" "),
  };
  return annotateTrip(trip, plan.days, plan.request);
}

function improveBases(
  regions: SelectedRegion[],
  request: ReturnType<typeof interpretRequest>,
  travel: TravelLookup,
  pool: Parameters<typeof buildDays>[3],
  skippedCountries: string[],
  countryNames: Record<string, string>,
): SelectedRegion[] {
  let best = regions;
  let bestScore = validatePlan(buildDays(best, request, travel, pool), request, travel, skippedCountries, countryNames).score;
  for (let i = 0; i < best.length; i++) {
    const alternatives = candidateBases(best[i].cluster, request, travel);
    for (const base of alternatives) {
      if (base.slug === best[i].base.slug) continue;
      if (request.interests.includes("beach") && best[i].base.category === "beach" && base.category !== "beach") continue;
      if (request.arrival && i === 0 && best[i].cluster.places.some((place) => place.slug === request.arrival!.slug)) continue;
      const next = best.map((region, index) => (index === i ? { ...region, base } : region));
      const score = validatePlan(buildDays(next, request, travel, pool), request, travel, skippedCountries, countryNames).score;
      if (score > bestScore) {
        best = next;
        bestScore = score;
      }
    }
  }
  return best;
}

function combinations<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [[]];
  if (size > items.length) return [];
  const out: T[][] = [];
  const walk = (start: number, chosen: T[]) => {
    if (chosen.length === size) {
      out.push([...chosen]);
      return;
    }
    for (let i = start; i < items.length; i++) {
      chosen.push(items[i]);
      walk(i + 1, chosen);
      chosen.pop();
    }
  };
  walk(0, []);
  return out;
}

function countryOptions(countries: string[], days: number): string[][] {
  if (countries.length <= 1) return [countries];
  const minDays = meaningfulDaysPerCountry(tripArchetypes(countries), days, countries.length);
  const options: string[][] = days >= countries.length * 2 ? [countries] : [];
  if (days < countries.length * minDays || countries.length > 2) {
    for (let size = countries.length - 1; size >= 1; size--) {
      if (days < size * 2 && size > 1) continue;
      for (const combo of combinations(countries, size)) {
        if (!combo.includes(countries[0])) continue;
        options.push(combo);
      }
    }
  }
  return options.length ? options : [countries.slice(0, 1)];
}

function candidateValue(
  days: ReturnType<typeof buildDays>,
  regions: SelectedRegion[],
  quality: ReturnType<typeof validatePlan>,
  request: ReturnType<typeof interpretRequest>,
): number {
  const stops = days.flatMap((day) => day.stops);
  const flagships = stops.filter((stop) => stop.kind === "attraction" && stop.editorialPriority === 1).length;
  const iconicDestinations = new Set(stops.filter((stop) => stop.kind === "destination" && stop.editorialPriority === 1).map((stop) => stop.slug)).size;
  const significance = stops.reduce((sum, stop) => sum + destinationSignificance(stop), 0) / 40;
  const beach = regions.some((region) => region.base.category === "beach") ? 10 : 0;
  const wantsBeach = request.interests.includes("beach") || request.countries.every((code) => code === "MV" || code === "SC" || code === "MU");
  const overnightBonus = request.days <= 4 ? 0 : regions.filter((region) => (region.base.recommendedDuration?.minHours ?? 0) >= 24).length * 3;
  const majorClusters = new Set(
    days.flatMap((day) => day.stops.filter((stop) => stop.kind === "attraction" && stop.editorialPriority === 1).map((stop) => stop.parentSlug ?? stop.slug)),
  );
  const overnightExcursions = days.filter((day) =>
    day.stops.some((stop) => stop.editorialPriority === 1 && stop.kind === "attraction" && (stop.parentSlug === day.base.slug || day.base.slug === stop.slug)),
  ).length;
  const longStayExcursions = request.interests.includes("beach")
    ? 0
    : regions.filter((region) => (region.base.recommendedDuration?.minHours ?? 0) >= 48 && region.days >= 2).length;
  return (
    quality.score +
    significance +
    overnightBonus +
    quality.coherentExcursionDays +
    Math.min(flagships, 6) * 3 +
    iconicDestinations * 4 +
    majorClusters.size * 2 +
    overnightExcursions * 2 +
    longStayExcursions * 5 +
    (wantsBeach ? beach : 0) -
    quality.rushedDays * 3 -
    quality.backtracking * 10
  );
}

function stayInArrivalCity(request: ReturnType<typeof interpretRequest>): boolean {
  return Boolean(
    request.days <= 6 &&
      request.countries.length === 1 &&
      request.arrival &&
      primaryCanFillTrip(request.arrival, request) &&
      !wantsAbuDhabiStay(request),
  );
}

function includesAbuDhabi(regions: { cluster?: { name: string; places: Place[] }; places?: Place[]; name?: string; base?: Place }[]): boolean {
  return regions.some((region) => {
    const places = region.cluster?.places ?? region.places ?? [];
    const name = region.cluster?.name ?? region.name ?? "";
    return name === "Abu Dhabi" || places.some((place) => place.slug === "abu-dhabi" || place.region === "Abu Dhabi");
  });
}

function exitPenalty(regions: SelectedRegion[], request: ReturnType<typeof interpretRequest>, travel: TravelLookup): number {
  const exit = request.departure ?? (request.days >= 6 ? request.arrival : null);
  const last = regions.at(-1)?.base;
  if (!exit || !last) return 0;
  return travel(last, exit, request.mode).durationMin / 18;
}

function planForCountries(
  request: ReturnType<typeof interpretRequest>,
  places: Place[],
  countryNames: Record<string, string>,
  travel: TravelLookup,
  skippedCountries: string[],
): { regions: SelectedRegion[]; days: ReturnType<typeof buildDays>; quality: ReturnType<typeof validatePlan> } {
  const pool = places.filter((p) => request.countries.includes(p.countryCode) && !p.openData);
  const clusters = feasibleRegions(mergeNearbyRegions(buildRegions(pool, request.countries), travel, request.mode), request, travel);
  const selected = selectRegions(clusters, request, travel).selected;
  const seeded =
    request.days <= 4 && !request.countries.every((code) => code === "MV" || code === "SC" || code === "MU")
      ? selected.filter((cluster) => !request.arrival || cluster.places.some((place) => place.slug === request.arrival!.slug)).slice(0, 1)
      : selected;
  const seededOrSelected = seeded.length ? seeded : selected.slice(0, 1);
  const ranked = [...clusters].sort((a, b) => b.places.length - a.places.length || a.id.localeCompare(b.id));
  const perCountry = request.countries.flatMap((code) => ranked.filter((cluster) => cluster.countryCode === code).slice(0, 3));
  const poolRegions = [...new Map([...seededOrSelected, ...perCountry].map((cluster) => [cluster.id, cluster])).values()];
  const islandTrip = request.countries.every((code) => code === "MV" || code === "SC" || code === "MU");
  const maxSize = request.days <= 4 && !islandTrip ? 1 : Math.max(1, Math.min(seeded.length || 1, poolRegions.length, Math.ceil(request.days / 2)));
  let bestRegions = improveBases(allocateDays(dropExtraLongHaul(sequenceRegions(seededOrSelected, request, travel), request, travel), request, travel), request, travel, pool, skippedCountries, countryNames);
  let bestDays = buildDays(bestRegions, request, travel, pool);
  let bestQuality = validatePlan(bestDays, request, travel, skippedCountries, countryNames);

  for (let size = 1; size <= maxSize; size++) {
    for (const combo of combinations(poolRegions, size)) {
      if (request.arrival && !combo.some((cluster) => cluster.places.some((place) => place.slug === request.arrival!.slug))) continue;
      if (stayInArrivalCity(request) && combo.length > 1) continue;
      if (wantsAbuDhabiStay(request) && request.countries.includes("AE") && !includesAbuDhabi(combo)) continue;
      if (request.days >= request.countries.length * 3 && request.countries.some((code) => !combo.some((cluster) => cluster.countryCode === code))) continue;
      if (request.days >= 6 && !(request.countries.length === 1 && request.arrival && primaryCanFillTrip(request.arrival, request)) && request.countries.some((code) => {
        const need = Math.min(2, seededOrSelected.filter((cluster) => cluster.countryCode === code).length);
        return combo.filter((cluster) => cluster.countryCode === code).length < need;
      })) continue;
      const ordered = dropExtraLongHaul(sequenceRegions(combo, request, travel), request, travel);
      if (!ordered.length) continue;
      const regions = improveBases(allocateDays(ordered, request, travel), request, travel, pool, skippedCountries, countryNames);
      const days = buildDays(regions, request, travel, pool);
      const quality = validatePlan(days, request, travel, skippedCountries, countryNames);
      const value = candidateValue(days, regions, quality, request) - exitPenalty(regions, request, travel);
      const bestValue = candidateValue(bestDays, bestRegions, bestQuality, request) - exitPenalty(bestRegions, request, travel);
      if (value > bestValue || (value === bestValue && quality.totalTravelMin < bestQuality.totalTravelMin)) {
        bestRegions = regions;
        bestDays = days;
        bestQuality = quality;
      }
    }
  }

  const routeClusters = overnightRegions(pool, travel, request).map(regionAsCluster);
  const routes = request.countries.length <= 2 ? generateRoutes(pool, request, travel).slice(0, 12) : [];
  for (const route of routes) {
    const seeded = regionsForRoute(route.bases, routeClusters.length ? routeClusters : clusters, request, travel);
    if (stayInArrivalCity(request) && seeded.length > 1) continue;
    if (wantsAbuDhabiStay(request) && request.countries.includes("AE") && !includesAbuDhabi(seeded)) continue;
    if (request.countries.every((code) => code === "MV" || code === "SC" || code === "MU") && seeded.length > 1) {
      const beach = seeded.find((item) => item.base.category === "beach" || item.cluster.places.some((place) => place.category === "beach"));
      if (beach && seeded[0].days > 1) {
        const moved = seeded[0].days - 1;
        seeded[0].days = 1;
        beach.days += moved;
      }
    }
    const regions = improveBases(seeded, request, travel, pool, skippedCountries, countryNames);
    const days = buildDays(regions, request, travel, pool);
    const quality = validatePlan(days, request, travel, skippedCountries, countryNames);
    const mixedConfidence = route.bases.slice(1).some((base, index) => travel(route.bases[index], base, request.mode).verification !== "estimate");
    const value = candidateValue(days, regions, quality, request) - route.backtracks * 4 - (mixedConfidence ? route.confidencePenalty : 0) - exitPenalty(regions, request, travel);
    const bestValue = candidateValue(bestDays, bestRegions, bestQuality, request) - exitPenalty(bestRegions, request, travel);
    if (value > bestValue || (value === bestValue && quality.totalTravelMin < bestQuality.totalTravelMin)) {
      bestRegions = regions;
      bestDays = days;
      bestQuality = quality;
    }
  }

  const endsAtDeparture = Boolean(request.departure && bestRegions.at(-1)?.base.slug === request.departure.slug);
  if (!endsAtDeparture) {
    const unused = [...bestRegions];
    const orderedClusters = sequenceRegions(bestRegions.map((region) => region.cluster), request, travel);
    const reordered: SelectedRegion[] = [];
    for (const cluster of orderedClusters) {
      const index = unused.findIndex((region) => region.cluster.id === cluster.id);
      if (index < 0) continue;
      reordered.push(unused.splice(index, 1)[0]);
    }
    reordered.push(...unused);
    if (reordered.length === bestRegions.length && reordered.some((region, index) => region.base.slug !== bestRegions[index].base.slug)) {
      bestRegions = reordered;
    }
  }

  if (request.departure && bestRegions.length) {
    const last = bestRegions.at(-1)!;
    const hop = travel(last.base, request.departure, request.mode).durationMin;
    if (last.base.slug !== request.departure.slug && hop > 45 && request.days >= 4) {
      const next = bestRegions.map((region) => ({ ...region }));
      const tail = next.at(-1)!;
      if (tail.days > 1) tail.days -= 1;
      else next.pop();
      const departureCluster =
        clusters.find((cluster) => cluster.places.some((place) => place.slug === request.departure!.slug)) ??
        next.at(-1)?.cluster ??
        tail.cluster;
      next.push({ cluster: departureCluster, base: request.departure, days: 1 });
      bestRegions = next;
    }
  }

  bestDays = buildDays(bestRegions, request, travel, pool);
  bestQuality = validatePlan(bestDays, request, travel, skippedCountries, countryNames);

  return { regions: bestRegions, days: bestDays, quality: bestQuality };
}

export function planTrip(
  request: TripRequest,
  places: Place[],
  countryNames: Record<string, string>,
  travel: TravelLookup = createTravelLookup(),
): PlanResult {
  const interpreted = interpretRequest(request, places);
  const options = countryOptions(interpreted.countries, interpreted.days);
  let best: { request: typeof interpreted; skipped: string[]; built: ReturnType<typeof planForCountries> } | null = null;

  for (const countries of options) {
    const skipped = interpreted.countries.filter((code) => !countries.includes(code));
    const scoped = interpretRequestForCountries(request, interpreted, countries, places);
    const built = planForCountries(scoped, places, countryNames, travel, skipped);
    const enoughDays = interpreted.days >= interpreted.countries.length * 3;
    if (enoughDays && skipped.length) continue;
    const coveragePenalty = skipped.length * 12;
    const score = candidateValue(built.days, built.regions, built.quality, scoped) - coveragePenalty - exitPenalty(built.regions, scoped, travel);
    const bestScore = best ? candidateValue(best.built.days, best.built.regions, best.built.quality, best.request) - best.skipped.length * 12 - exitPenalty(best.built.regions, best.request, travel) : -Infinity;
    if (!best || score > bestScore) best = { request: scoped, skipped, built };
  }

  const chosen = best!;
  const quality = chosen.built.quality;
  if (quality.score < 75) quality.warnings.push("This itinerary is below the usual quality bar and should be reviewed before relying on it.");
  for (const code of chosen.skipped) {
    quality.warnings.push(
      `There wasn't room for ${countryNames[code] ?? code} in ${interpreted.days} days without cutting the rest of the trip too thin — add days or drop a country.`,
    );
  }
  const diagnostic = buildCoverageDiagnostic(places, chosen.built.regions, chosen.built.days, chosen.request, travel);
  if (process.env.ATLAS_DEBUG === "1") {
    console.debug("[atlas:coverage]", {
      selected: diagnostic.selected,
      omittedMajor: diagnostic.omittedMajor,
      overlaps: diagnostic.overlaps,
      categories: diagnostic.categories,
    });
  }
  const plan: PlannedTrip = {
    request: chosen.request,
    regions: chosen.built.regions,
    days: chosen.built.days,
    quality,
    warnings: quality.warnings,
    assumptions: chosen.request.assumptions,
    diagnostic,
  };
  return {
    trip: toTrip(plan, request, countryNames),
    warnings: [...new Set([...quality.warnings, ...chosen.request.assumptions])],
    assumptions: chosen.request.assumptions,
    quality,
    plan,
  };
}
