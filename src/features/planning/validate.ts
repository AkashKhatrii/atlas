import { hoursOn, weekdayName } from "@/lib/opening-hours";
import { dedupeIssues, scoreWithIssues, sortIssues, validationStatus, type PlanIssue } from "./assessment";
import { findExperienceIssues } from "./experiences";
import { dayCapacity, MOVE_DAY_MIN_TRAVEL, noSightseeingDay, visitBudget } from "./days";
import { deservesOvernight, isAlpine, isFullDay, isMajorExcursion, seasonBand } from "./metadata";
import { isLocalHop, parentBase } from "./relationships";
import { assessRoute } from "./route-quality";
import { dayDate, scheduleDay } from "./schedule";
import { maxSharedTravelMin, maxTransferDayMin, weakestVerification } from "./travel";
import type { DayPlan, InterpretedRequest, QualityReport, TravelLookup } from "./types";

const formatClock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(Math.round(minutes) % 60).padStart(2, "0")}`;

/**
 * Deterministic feasibility check shared by Standard and AI planning. Each day is re-scheduled with the
 * same travel lookup the plan was built with, so issues reflect the actual timeline, not the generator's
 * intentions. The score is capped by the most severe open issue.
 */
export function validatePlan(
  days: DayPlan[],
  request: InterpretedRequest,
  travel: TravelLookup,
  skippedCountries: string[],
  countryNames: Record<string, string>,
  options: { allowRepeats?: ReadonlySet<string> } = {},
): QualityReport {
  const warnings: string[] = [];
  const issues: PlanIssue[] = [];
  const emptyDays = days.filter((d) => d.stops.length === 0 && !noSightseeingDay(request, d.dayIndex)).length;
  const stays = days.flatMap((d) => (d.stay ? [d.stay.slug] : []));
  const stayChanges = stays.slice(1).filter((s, i) => s !== stays[i]).length;
  const totalTravelMin = days.reduce((sum, d) => sum + d.travelMin, 0);
  let backtracking = 0;
  const seenRegions: string[] = [];
  // Ending where the trip began (a round trip to the departure city) is not backtracking.
  const returnStart = days.length - [...days].reverse().findIndex((d) => d.base.slug !== request.departure?.slug);
  for (const day of days) {
    const homeward = request.departure && day.dayIndex >= returnStart;
    if (!homeward && seenRegions.includes(day.regionName) && seenRegions.at(-1) !== day.regionName) backtracking++;
    if (seenRegions.at(-1) !== day.regionName) seenRegions.push(day.regionName);
  }
  if (backtracking) issues.push({ severity: "medium", code: "backtracking", message: "The route returns to a region it already left." });

  let seasonalWarnings = 0;
  let thinDays = 0;
  let rushedDays = 0;
  let coherentExcursionDays = 0;
  let distantParentVisits = 0;
  let unknownHours = 0;
  let checkedStops = 0;
  const categories = new Set<string>();
  const interestsHit = new Set<string>();
  const hops: { verification: ReturnType<TravelLookup>["verification"] }[] = [];
  const places = days.flatMap((day) => [day.base, ...day.stops]);
  const lastIndex = days.length - 1;

  for (const day of days) {
    const label = `Day ${day.dayIndex + 1}`;
    const arrivingFrom = day.dayIndex === 0 ? request.arrival : day.start;
    const inbound = arrivingFrom && arrivingFrom.slug !== day.base.slug ? travel(arrivingFrom, day.base, request.mode) : null;
    const transferDay = Boolean(inbound && inbound.durationMin > maxSharedTravelMin(request.pace));
    const transferOnly = day.travelMin > 150 && day.stops.every((stop) => stop.slug === day.base.slug || stop.kind === "destination");
    const practicalLastDay = day.dayIndex === lastIndex && day.stops.some((stop) => stop.slug === day.base.slug || stop.parentSlug === day.base.slug);
    if (!transferOnly && !practicalLastDay && !noSightseeingDay(request, day.dayIndex) && (day.stops.length === 0 || (day.stops.length === 1 && day.stops[0].slug === day.base.slug && day.dayIndex > 0 && day.visitHours <= 3))) {
      thinDays++;
      warnings.push(`${label} is thin for a ${request.pace} itinerary.`);
      issues.push({ severity: "low", code: "thin-day", dayIndex: day.dayIndex, message: `${label} is thin for a ${request.pace} itinerary.` });
    }

    if (inbound && inbound.durationMin > maxTransferDayMin(request.pace)) {
      issues.push({
        severity: "critical",
        code: "overloaded-transfer-day",
        dayIndex: day.dayIndex,
        message: `${label}: the ${day.start.name} → ${day.base.name} journey (about ${inbound.durationMin} min door to door) is too long for one day at a ${request.pace} pace.`,
      });
    }
    const heavyLimit = request.pace === "relaxed" ? 150 : 210;
    const heavyStops = day.stops.filter((stop) => isMajorExcursion(stop) || (isFullDay(stop) && stop.kind === "attraction"));
    // A mountain railway or similar day trip is mostly the journey up and back; that is the excursion itself.
    const excursionDay = !transferDay && heavyStops.length === 1 && day.stops.length <= 2 && day.travelMin <= heavyLimit + 120;
    if (day.travelMin > heavyLimit) {
      warnings.push(`${label} contains a lot of estimated travel for a ${request.pace} itinerary.`);
      issues.push({
        severity: excursionDay ? "low" : transferDay && day.visitHours <= 3 ? "medium" : "high",
        code: "heavy-travel",
        dayIndex: day.dayIndex,
        message: excursionDay
          ? `${label} is a full excursion day: about ${day.travelMin} min of the day is the journey to and from ${heavyStops[0].name}.`
          : `${label} has about ${day.travelMin} min of travel${transferDay ? " (a transfer day)" : ""}, a lot for a ${request.pace} itinerary.`,
      });
    }
    if (day.travelMin > 360 && day.visitHours > 3) warnings.push(`${label} combines a long transfer with too much sightseeing.`);
    if (day.dayIndex === 0 && days.length > 1 && heavyStops.length && request.arrivalHour === null) {
      issues.push({
        severity: "high",
        code: "arrival-day-excursion",
        dayIndex: 0,
        slug: heavyStops[0].slug,
        message: `${label} is the arrival day, but ${heavyStops[0].name} takes most of a day and no arrival time is set.`,
      });
    }
    if (transferDay && heavyStops.length) {
      issues.push({
        severity: "high",
        code: "excursion-on-transfer-day",
        dayIndex: day.dayIndex,
        slug: heavyStops[0].slug,
        message: `${label} changes base (${inbound!.durationMin} min) and also includes ${heavyStops[0].name}, a long excursion.`,
      });
    }
    if (day.dayIndex === lastIndex && days.length > 1 && heavyStops.length && request.departureHour === null) {
      issues.push({
        severity: "high",
        code: "departure-day-excursion",
        dayIndex: day.dayIndex,
        slug: heavyStops[0].slug,
        message: `${label} is the departure day, but ${heavyStops[0].name} takes most of a day and no departure time is set.`,
      });
    }

    const budget = visitBudget(request, day.dayIndex, inbound?.durationMin ?? 0);
    if (budget !== null && day.visitHours > budget + 0.5) {
      const why =
        inbound && inbound.durationMin >= MOVE_DAY_MIN_TRAVEL
          ? `changes base (about ${inbound.durationMin} min door to door)`
          : day.dayIndex === 0
            ? `is the arrival day${request.arrivalHour === null ? " and no arrival time is set" : ""}`
            : `is the departure day${request.departureHour === null ? " and no departure time is set" : ""}`;
      issues.push({
        severity: "medium",
        code: "rushed-day",
        dayIndex: day.dayIndex,
        message: `${label} ${why}, but plans ${day.visitHours} h of sightseeing; about ${budget} h fits comfortably.`,
      });
    }
    // Full days are limited by the pace, with time for meals and breaks, not just by what the clock allows.
    const comfortable = dayCapacity(request, day.dayIndex) + 1;
    if (budget === null && day.visitHours > comfortable) {
      rushedDays++;
      issues.push({
        severity: "medium",
        code: "overloaded-day",
        dayIndex: day.dayIndex,
        message: `${label} plans about ${day.visitHours} h of sightseeing; about ${Math.floor(comfortable)} h leaves room for meals and breaks at a ${request.pace} pace.`,
      });
    }

    const majors = day.stops.filter((stop) => isMajorExcursion(stop));
    if (majors.length >= 2) {
      rushedDays++;
      warnings.push(`${label} combines more than one major excursion.`);
      issues.push({ severity: "medium", code: "rushed-day", dayIndex: day.dayIndex, message: `${label} combines more than one major excursion.` });
    }
    const related = day.stops.filter((stop) => stop.slug === day.base.slug || stop.parentSlug === day.base.slug || isLocalHop(day.base, stop, travel, request));
    if (majors.length === 1 || (related.length >= 2 && day.stops.length >= 2)) coherentExcursionDays++;

    // Opening hours and timing, from the same schedule the planner builds.
    const date = dayDate(request, day.dayIndex);
    const schedule = scheduleDay(day.stops, day.base, day.stay, request, travel, day.dayIndex, inbound?.durationMin ?? 0);
    for (const stop of day.stops) {
      if (stop.kind === "destination" || stop.partOf) continue;
      checkedStops++;
      if (!stop.openingHours) unknownHours++;
      const open = hoursOn(stop.openingHours, date);
      if (open?.status === "closed" && date) {
        issues.push({ severity: "critical", code: "closed-day", dayIndex: day.dayIndex, slug: stop.slug, message: `${label} (${weekdayName(date)}): ${stop.name} is closed that day (${stop.openingHours!.label}).` });
      } else if (schedule.outsideHours.some((p) => p.slug === stop.slug)) {
        issues.push({ severity: "critical", code: "outside-hours", dayIndex: day.dayIndex, slug: stop.slug, message: `${label}: ${stop.name} can't be visited within its recorded opening hours (${stop.openingHours?.label ?? "recorded"}).` });
      }
    }
    if (schedule.finishMin > 22 * 60) {
      issues.push({ severity: "high", code: "late-finish", dayIndex: day.dayIndex, message: `${label} runs until about ${formatClock(schedule.finishMin)} once travel is included.` });
    } else if (schedule.finishMin > schedule.windowEndMin + 45) {
      issues.push({ severity: "medium", code: "late-finish", dayIndex: day.dayIndex, message: `${label} runs past a comfortable ${formatClock(schedule.windowEndMin)} finish once travel is included.` });
    }

    if (inbound) hops.push(inbound);
    for (const stop of day.stops) {
      hops.push(travel(day.base, stop, request.mode));
      categories.add(stop.category);
      if (request.interests.includes(stop.category)) interestsHit.add(stop.category);
      if (seasonBand(stop, request.month) === "avoid") {
        seasonalWarnings++;
        warnings.push(`${stop.name} is outside its usual season for these dates. Operating times are unverified.`);
        issues.push({ severity: "medium", code: "season", dayIndex: day.dayIndex, slug: stop.slug, message: `${stop.name} is outside its usual season for these dates. Operating times are unverified.` });
      }
      const parent = parentBase(stop, places) ?? (stop.parentSlug ? days.map((item) => item.base).find((base) => base.slug === stop.parentSlug) : null);
      if (parent && deservesOvernight(parent) && parent.slug !== day.base.slug && !isLocalHop(day.base, parent, travel, request)) {
        distantParentVisits++;
      }
    }
  }

  issues.push(...findExperienceIssues(days.map((d) => ({ dayIndex: d.dayIndex, stops: d.stops })), { allowRepeats: options.allowRepeats }));
  if (unknownHours) {
    issues.push({ severity: "low", code: "hours-unknown", message: `Opening hours are not recorded for ${unknownHours} of ${checkedStops} stops; their times are provisional.` });
  }

  if (emptyDays) {
    warnings.push(`${emptyDays} day${emptyDays > 1 ? "s have" : " has"} no stops.`);
    issues.push({ severity: "medium", code: "empty-day", message: `${emptyDays} day${emptyDays > 1 ? "s have" : " has"} no stops.` });
  }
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
    const message = `There wasn't room for ${countryNames[code] ?? code} in ${request.days} days — add days or drop a country.`;
    warnings.push(message);
    issues.push({ severity: "medium", code: "skipped-country", message });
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
        issues.push({ severity: "medium", code: "far-departure", message: `The final overnight stay is far from ${request.departure.name} (about ${hop.durationMin} min).` });
      }
    }
  }

  const route = assessRoute(days.map((d) => d.stay ?? d.base), request, travel);
  issues.push(...route.issues);
  for (const issue of route.issues) warnings.push(issue.message);
  const routeBurden = Math.max(0, route.totalMin - route.budgetMin) / 10;

  const uniqueWarnings = [...new Set(warnings)];
  const interestCoverage = request.interests.length ? interestsHit.size / request.interests.length : 1;
  const diversity = Math.min(1, categories.size / 4);
  const regionsVisited = new Set(days.map((day) => day.regionName)).size;
  const flagships = days.flatMap((day) => day.stops).filter((stop) => stop.editorialPriority === 1 && stop.kind === "attraction").length;
  // Coverage saturates quickly: more regions or more sights don't make a better trip on their own.
  const coverage = Math.min(12, Math.min(regionsVisited, 3) * 2 + Math.min(flagships, 3) * 2 + Math.round(diversity * 4));
  const confidence = weakestVerification(hops);
  const transportConfidence = hops.some((hop) => hop.verification !== confidence) ? "mixed" : confidence;
  const planScore = Math.max(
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
          routeBurden -
          Math.max(0, totalTravelMin - days.length * 110) / 25 -
          (1 - interestCoverage) * 16,
      ),
    ),
  );
  // A plan with no stops at all has nothing to validate, so it must never read as ready.
  const totalStops = days.reduce((sum, day) => sum + day.stops.length, 0);
  if (totalStops === 0) {
    const names = request.countries.map((code) => countryNames[code] ?? code).join(", ");
    issues.push({
      severity: "critical",
      code: "empty-plan",
      message: `ATLAS couldn't place any experiences in ${names}. Its curated catalogue has no places for ${request.countries.length > 1 ? "these countries" : "this country"} yet, so the plan can't be built.`,
    });
  }
  const finalIssues = sortIssues(dedupeIssues(issues));
  // Issue penalties don't stack on the plan score's own deductions: the lower of the two wins, and the
  // most severe open issue caps it.
  const score = Math.min(planScore, scoreWithIssues(100, finalIssues));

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
    issues: finalIssues,
    status: validationStatus(finalIssues, { unknownHours, stops: checkedStops, undated: !request.startDate }),
  };
}
