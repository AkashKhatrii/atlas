import { deservesOvernight, isAlpine, isMajorExcursion, seasonBand } from "./metadata";
import { isLocalHop, parentBase } from "./relationships";
import { weakestVerification } from "./travel";
import type { DayPlan, InterpretedRequest, QualityReport, TravelLookup } from "./types";

export function validatePlan(
  days: DayPlan[],
  request: InterpretedRequest,
  travel: TravelLookup,
  skippedCountries: string[],
  countryNames: Record<string, string>,
): QualityReport {
  const warnings: string[] = [];
  const emptyDays = days.filter((d) => d.stops.length === 0).length;
  const stays = days.flatMap((d) => (d.stay ? [d.stay.slug] : []));
  const stayChanges = stays.slice(1).filter((s, i) => s !== stays[i]).length;
  const totalTravelMin = days.reduce((sum, d) => sum + d.travelMin, 0);
  let backtracking = 0;
  const seenRegions: string[] = [];
  for (const day of days) {
    if (seenRegions.includes(day.regionName) && seenRegions.at(-1) !== day.regionName) backtracking++;
    if (seenRegions.at(-1) !== day.regionName) seenRegions.push(day.regionName);
  }

  let seasonalWarnings = 0;
  let thinDays = 0;
  let rushedDays = 0;
  let coherentExcursionDays = 0;
  let distantParentVisits = 0;
  const categories = new Set<string>();
  const interestsHit = new Set<string>();
  const hops: { verification: ReturnType<TravelLookup>["verification"] }[] = [];
  const places = days.flatMap((day) => [day.base, ...day.stops]);

  for (const day of days) {
    const transferOnly = day.travelMin > 150 && day.stops.every((stop) => stop.slug === day.base.slug || stop.kind === "destination");
    const practicalLastDay = day.dayIndex === days.length - 1 && day.stops.some((stop) => stop.slug === day.base.slug || stop.parentSlug === day.base.slug);
    if (!transferOnly && !practicalLastDay && (day.stops.length === 0 || (day.stops.length === 1 && day.stops[0].slug === day.base.slug && day.dayIndex > 0 && day.visitHours <= 3))) {
      thinDays++;
      warnings.push(`Day ${day.dayIndex + 1} is thin for a ${request.pace} itinerary.`);
    }
    if (day.travelMin > (request.pace === "relaxed" ? 150 : 210)) {
      warnings.push(`Day ${day.dayIndex + 1} contains a lot of estimated travel for a ${request.pace} itinerary.`);
    }
    if (day.travelMin > 360 && day.visitHours > 3) {
      warnings.push(`Day ${day.dayIndex + 1} combines a long transfer with too much sightseeing.`);
    }
    const majors = day.stops.filter((stop) => isMajorExcursion(stop));
    if (majors.length >= 2) {
      rushedDays++;
      warnings.push(`Day ${day.dayIndex + 1} combines more than one major excursion.`);
    }
    const related = day.stops.filter((stop) => stop.slug === day.base.slug || stop.parentSlug === day.base.slug || isLocalHop(day.base, stop, travel, request));
    if (majors.length === 1 || (related.length >= 2 && day.stops.length >= 2)) coherentExcursionDays++;

    if (day.dayIndex > 0) hops.push(travel(day.start, day.base, request.mode));
    for (const stop of day.stops) {
      hops.push(travel(day.base, stop, request.mode));
      categories.add(stop.category);
      if (request.interests.includes(stop.category)) interestsHit.add(stop.category);
      if (seasonBand(stop, request.month) === "avoid") {
        seasonalWarnings++;
        warnings.push(`${stop.name} is outside its usual season for these dates. Operating times are unverified.`);
      }
      const parent = parentBase(stop, places) ?? (stop.parentSlug ? days.map((item) => item.base).find((base) => base.slug === stop.parentSlug) : null);
      if (parent && deservesOvernight(parent) && parent.slug !== day.base.slug && !isLocalHop(day.base, parent, travel, request)) {
        distantParentVisits++;
      }
    }
  }

  if (emptyDays) warnings.push(`${emptyDays} day${emptyDays > 1 ? "s have" : " has"} no stops.`);
  if (stayChanges >= 4) warnings.push("This plan changes overnight bases often.");
  if (request.walkingTolerance === "low") {
    warnings.push("Walking tolerance is low, so steep or long outdoor walks were avoided where possible.");
  }
  const alpine = request.countries.some((c) => c === "CH" || c === "AT") || days.some((d) => d.stops.some(isAlpine));
  if (request.month && [12, 1, 2].includes(request.month) && alpine) {
    warnings.push("Winter weather can close mountain transport. Operating times are unverified.");
  }
  if (request.countries.some((c) => c === "MV" || c === "SC" || c === "MU")) {
    warnings.push("Island transfers are estimated. Ferry, boat and flight times are unverified.");
  }
  for (const code of skippedCountries) {
    warnings.push(`There wasn't room for ${countryNames[code] ?? code} in ${request.days} days — add days or drop a country.`);
  }

  let departurePenalty = 0;
  if (request.departure && days.length >= 2) {
    const lastStay = days.at(-2)?.stay;
    if (lastStay) {
      const hop = travel(lastStay, request.departure, request.mode);
      hops.push(hop);
      if (hop.durationMin > 150) {
        departurePenalty = 8;
        warnings.push(`The final overnight stay is far from ${request.departure.name}.`);
      }
    }
  }

  const uniqueWarnings = [...new Set(warnings)];
  const interestCoverage = request.interests.length ? interestsHit.size / request.interests.length : 1;
  const diversity = Math.min(1, categories.size / 4);
  const regionsVisited = new Set(days.map((day) => day.regionName)).size;
  const flagships = days.flatMap((day) => day.stops).filter((stop) => stop.editorialPriority === 1 && stop.kind === "attraction").length;
  const coverage = Math.min(12, regionsVisited * 3 + Math.min(flagships, 3) * 2 + Math.round(diversity * 4));
  const confidence = weakestVerification(hops);
  const transportConfidence = hops.some((hop) => hop.verification !== confidence) ? "mixed" : confidence;
  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        88 +
          coverage +
          Math.min(coherentExcursionDays, 4) -
          emptyDays * 20 -
          thinDays * 6 -
          rushedDays * 5 -
          stayChanges * 3 -
          backtracking * 8 -
          seasonalWarnings * 3 -
          distantParentVisits * 7 -
          departurePenalty -
          Math.max(0, totalTravelMin - days.length * 110) / 25 -
          (1 - interestCoverage) * 16,
      ),
    ),
  );

  return {
    score,
    emptyDays,
    stayChanges,
    totalTravelMin,
    backtracking,
    seasonalWarnings,
    unverifiedTravel: confidence !== "timetable",
    interestCoverage,
    diversity,
    coherentExcursionDays,
    rushedDays,
    transportConfidence,
    warnings: uniqueWarnings,
  };
}
