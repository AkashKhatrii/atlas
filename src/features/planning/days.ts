import { weeklyClosures } from "@/lib/opening-hours";
import type { Place } from "@/types/domain";
import { dayTripFits, walkingAllowed } from "./feasibility";
import { deservesOvernight, isFullDay, isMajorExcursion, isWeatherSensitive, seasonBand, visitHours } from "./metadata";
import { groupRelated, relationBetween } from "./experiences";
import { canCombine, isLocalHop, liesOnCorridor } from "./relationships";
import { isExcluded, primaryCanFillTrip, wantsAbuDhabiStay } from "./preferences";
import { categoryLimit, destinationSignificance, experienceAnchor, isGeographicLandmark, museumTripLimit, overlapsExperience, preferenceScore } from "./significance";
import { dayDate, orderStops, scheduleDay } from "./schedule";
import { maxSharedTravelMin, travelProvenanceLabel, weakestVerification } from "./travel";
import type { DayPlan, InterpretedRequest, SelectedRegion, TravelLookup } from "./types";

const PACE = {
  relaxed: { hours: 6.5, rest: 1.2 },
  balanced: { hours: 8, rest: 0.8 },
  packed: { hours: 9.5, rest: 0.5 },
} as const;

export function dayCapacity(request: InterpretedRequest, dayIndex: number): number {
  let hours = PACE[request.pace].hours - PACE[request.pace].rest;
  // Without a landing or departure time, the traveller may be in transit: keep those days light.
  if (dayIndex === 0) {
    if (request.arrivalHour !== null && request.arrivalHour >= 17) hours = 1.5;
    else if (request.arrivalHour !== null && request.arrivalHour >= 14) hours = 3;
    else hours = Math.min(hours, request.arrivalHour === null ? 2.5 : 4);
  }
  if (dayIndex === request.days - 1) {
    if (request.departureHour !== null && request.departureHour <= 10) hours = 1.5;
    else hours = Math.min(hours, request.departureHour === null ? 2.5 : 4.5);
  }
  return hours;
}

/** Arriving in the evening or leaving in the morning leaves no time to sightsee that day. */
export function noSightseeingDay(request: InterpretedRequest, dayIndex: number): boolean {
  if (request.days <= 1) return false;
  if (dayIndex === 0 && request.arrivalHour !== null && request.arrivalHour >= 18) return true;
  return dayIndex === request.days - 1 && request.departureHour !== null && request.departureHour <= 10;
}

/** Journeys at least this long make a base change a travel day with a reduced sightseeing budget. */
export const MOVE_DAY_MIN_TRAVEL = 60;
/** Dropping bags and checking in around a base change. */
const SETTLING_IN_HOURS = 0.5;

/** Sightseeing hours left on a day that changes base: the day's capacity minus the journey and settling in. */
export function moveDayVisitHours(request: InterpretedRequest, dayIndex: number, inboundMin: number): number {
  return Math.max(1.5, Math.round((dayCapacity(request, dayIndex) - inboundMin / 60 - SETTLING_IN_HOURS) * 2) / 2);
}

/**
 * The sightseeing budget for days that must stay light: arrival and departure days (shorter still when
 * the times are unknown) and days that change base. Other days are limited by their schedule instead.
 */
export function visitBudget(request: InterpretedRequest, dayIndex: number, inboundMin: number): number | null {
  if (inboundMin >= MOVE_DAY_MIN_TRAVEL) return moveDayVisitHours(request, dayIndex, inboundMin);
  if (request.days > 1 && (dayIndex === 0 || dayIndex === request.days - 1)) return dayCapacity(request, dayIndex);
  return null;
}

/**
 * On a short day, don't start a cluster that can't be finished within it:
 * otherwise its remaining sights get pushed to another day (e.g. Old Dubai split in two).
 */
function clusterFitsDay(place: Place, pool: Place[], used: Set<string>, hours: number): boolean {
  if (hours >= 4 || !place.cluster) return true;
  const load = pool
    .filter((p) => p.cluster === place.cluster && !used.has(p.slug) && p.kind === "attraction" && !isFullDay(p))
    .reduce((sum, p) => sum + visitHours(p), 0);
  return load <= hours;
}

function dayIndexLimit(request: InterpretedRequest, dayIndex: number): boolean {
  if (dayIndex === 0 && request.arrivalHour !== null && request.arrivalHour >= 14) return true;
  if (dayIndex === request.days - 1) return true;
  return false;
}

function allowed(place: Place, request: InterpretedRequest): boolean {
  // Nested experiences are seen through their parent's visit, never as a stop of their own.
  if (place.partOf) return false;
  if (!walkingAllowed(place, request)) return false;
  if (seasonBand(place, request.month) === "avoid") return false;
  if (isExcluded(place, request)) return false;
  return true;
}

function candidateScore(
  place: Place,
  request: InterpretedRequest,
  usedCategories: Set<string>,
  hopMin: number,
  base: Place,
  baseHopMin: number,
  usedClusters: Set<string> = new Set(),
): number {
  const band = seasonBand(place, request.month);
  const season = band === "best" ? 6 : band === "avoid" ? -16 : band === "acceptable" ? -8 : 0;
  const variety = usedCategories.has(place.category) ? -8 : 6;
  const primary = request.arrival ?? base;
  const local = place.region === base.region ? 10 : request.days <= 6 && primaryCanFillTrip(primary, request) ? -18 : 0;
  const village = place.settlementType === "village" && baseHopMin <= 40 ? 8 : 0;
  const cluster = place.cluster ? (usedClusters.has(place.cluster) ? -16 : 12) : 0;
  const significance = destinationSignificance(place);
  const iconic = place.kind === "destination" && place.editorialPriority === 1 ? 14 : 0;
  return preferenceScore(place, request) + significance / 3 + iconic + village + season + variety + local + cluster - hopMin / 10;
}

function fitsDayMix(place: Place, stops: Place[], request: InterpretedRequest, base: Place): boolean {
  if (isGeographicLandmark(place) || overlapsExperience(place, stops)) return false;
  if (stops.length) {
    const stopClusters = [...new Set(stops.map((stop) => stop.cluster).filter((cluster): cluster is string => Boolean(cluster)))];
    if (stopClusters.length === 1 && place.cluster && place.cluster !== stopClusters[0]) return false;
    const anchors = stops.map((stop) => experienceAnchor(stop, base));
    const focus = anchors.find((anchor) => anchor !== base.slug) ?? base.slug;
    const anchor = experienceAnchor(place, base);
    if (anchor !== focus && !(focus === base.slug && anchor === base.slug)) return false;
  }
  if (place.kind === "destination") {
    if (deservesOvernight(place) && stops.length > 0) return false;
    return !stops.some((stop) => stop.kind === "destination");
  }
  const same = stops.filter((stop) => stop.kind === "attraction" && stop.category === place.category).length;
  const clustered = Boolean(place.cluster && stops.some((stop) => stop.cluster === place.cluster));
  return same < (clustered ? Math.max(categoryLimit(place.category, request), 4) : categoryLimit(place.category, request));
}

function museumAllowed(place: Place, used: Set<string>, places: Place[], request: InterpretedRequest): boolean {
  if (place.category !== "museum") return true;
  const usedMuseums = [...used].filter((slug) => places.find((item) => item.slug === slug)?.category === "museum").length;
  const limit = museumTripLimit(request);
  if (usedMuseums >= limit) return false;
  if (usedMuseums < limit - 1 || !place.parentSlug) return true;
  // Keep the last museum slot for the stronger museum in the same city.
  return !places.some(
    (other) =>
      other.category === "museum" &&
      other.slug !== place.slug &&
      !used.has(other.slug) &&
      !other.openData &&
      other.parentSlug === place.parentSlug &&
      allowed(other, request) &&
      destinationSignificance(other) > destinationSignificance(place),
  );
}

function reachablePool(
  region: SelectedRegion,
  regions: SelectedRegion[],
  places: Place[],
  request: InterpretedRequest,
  travel: TravelLookup,
  dayHours: number,
): Place[] {
  const bases = regions.map((item) => item.base);
  const reserved = new Set(bases.map((base) => base.slug));
  return places
    .filter((place) => place.countryCode === region.base.countryCode && !place.openData && !/airport/i.test(place.slug) && !/airport/i.test(place.name))
    .filter((place) => place.slug !== region.base.slug && allowed(place, request) && !isGeographicLandmark(place))
    .filter((place) => !reserved.has(place.slug) || place.slug === region.base.slug)
    .filter((place) => dayTripFits(region.base, place, travel, request, dayHours))
    .filter((place) => {
      if (deservesOvernight(place) && !isLocalHop(region.base, place, travel, request)) return false;
      if (place.parentSlug && place.parentSlug !== region.base.slug) {
        const parent = places.find((item) => item.slug === place.parentSlug);
        if (parent && deservesOvernight(parent) && !isLocalHop(region.base, parent, travel, request)) return false;
        if (parent && !isLocalHop(region.base, parent, travel, request) && !region.cluster.places.some((member) => member.slug === parent.slug)) return false;
        if (regions.some((item) => item.base.slug === place.parentSlug)) return false;
      }
      if (request.days <= 6 && request.arrival && primaryCanFillTrip(request.arrival, request) && place.region !== request.arrival.region && !wantsAbuDhabiStay(request)) return false;
      if (region.cluster.places.some((member) => member.slug === place.slug)) return true;
      if (place.parentSlug === region.base.slug) return true;
      return isLocalHop(region.base, place, travel, request);
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

export function buildDays(
  regions: SelectedRegion[],
  request: InterpretedRequest,
  travel: TravelLookup,
  places: Place[] = regions.flatMap((region) => region.cluster.places),
): DayPlan[] {
  const days: DayPlan[] = [];
  const used = new Set<string>();
  const placesBySlug = new Map(places.map((place) => [place.slug, place]));
  let previousStay: Place | null = null;
  let dayIndex = 0;

  for (const region of regions) {
    for (let n = 0; n < region.days && dayIndex < request.days; n++) {
      const localDay = dayIndexLimit(request, dayIndex);
      const hoursToday = dayCapacity(request, dayIndex);
      const pool = reachablePool(region, regions, places, request, travel, localDay ? Math.min(hoursToday, 4.5) : hoursToday);
      const start = previousStay ?? region.base;
      const moving = previousStay !== null && previousStay.slug !== region.base.slug;
      const inbound = moving ? travel(previousStay!, region.base, request.mode).durationMin : 0;
      const transferDay = inbound > maxSharedTravelMin(request.pace);
      const restDay = noSightseeingDay(request, dayIndex);
      let remaining = restDay ? 0 : dayCapacity(request, dayIndex) - inbound / 60;
      const stops: Place[] = [];
      const usedCategories = new Set<string>();
      let travelMin = inbound;
      let visit = 0;
      const sightCap = transferDay ? 2.5 : dayCapacity(request, dayIndex);
      const legs: string[] = [];
      if (moving) legs.push(`${previousStay!.name} to ${region.base.name}, about ${inbound} min ${travelProvenanceLabel(travel(previousStay!, region.base, request.mode).verification)}`);

      const firstDayHere = n === 0;
      // A city with several curated sights is explored through them, not as a vague "city" block.
      const baseDistricts = new Set(pool.filter((p) => p.parentSlug === region.base.slug && p.cluster && !used.has(p.slug)).map((p) => p.cluster));
      const baseHasSights = baseDistricts.size >= 2;
      const excursionDay =
        !restDay &&
        !transferDay &&
        !localDay &&
        (region.days >= 2 || (dayIndex > 0 && dayIndex < request.days - 1)) &&
        (n === 1 || n === 0 && dayIndex > 0 && (region.days === 1 || dayIndex === request.days - 2));
      if (excursionDay) {
        const flagships = pool
          .filter((p) => !used.has(p.slug) && p.kind === "attraction" && (isFullDay(p) || isMajorExcursion(p)) && p.editorialPriority === 1)
          .sort((a, b) => {
            const attraction = Number(b.kind === "attraction") - Number(a.kind === "attraction");
            if (attraction) return attraction;
            return travel(region.base, a, request.mode).durationMin - travel(region.base, b, request.mode).durationMin || a.slug.localeCompare(b.slug);
          });
        const flagshipDay = flagships.find((place) => {
          const hop = travel(region.base, place, request.mode);
          if (visitHours(place) + hop.durationMin / 60 > remaining + 1.5) return false;
          return scheduleDay([place], region.base, dayIndex < request.days - 1 ? region.base : null, request, travel, dayIndex, inbound).feasible;
        });
        if (flagshipDay) {
          const hop = travel(region.base, flagshipDay, request.mode);
          stops.push(flagshipDay);
          used.add(flagshipDay.slug);
          visit = visitHours(flagshipDay);
          travelMin += hop.durationMin;
          legs.push(`${region.base.name} to ${flagshipDay.name}, about ${hop.durationMin} min ${travelProvenanceLabel(hop.verification)}`);
          remaining = 0;
        }
      }
      if (firstDayHere && !baseHasSights && remaining >= 2 && stops.length === 0 && !used.has(region.base.slug)) {
        stops.push(region.base);
        used.add(region.base.slug);
        const hours = Math.min(dayIndex === 0 ? 2 : inbound > 60 ? 2 : visitHours(region.base), remaining, transferDay ? 2 : dayIndex === 0 ? 2 : 3);
        if (transferDay) {
          visit = Math.min(hours, 2.5);
        }
        remaining -= hours;
        visit += hours;
        usedCategories.add(region.base.category);
      }

      const skipped = new Set<string>();
      for (;;) {
        if (remaining <= 1.2 || visit >= sightCap) break;
        if (transferDay && (stops.length >= 1 || visit >= 2)) break;
        const from = stops.at(-1) ?? region.base;
        const usedClusters = new Set(
          [...used].map((slug) => placesBySlug.get(slug)?.cluster).filter((cluster): cluster is string => Boolean(cluster)),
        );
        const place = pool
          .filter((p) => !used.has(p.slug) && !skipped.has(p.slug) && fitsDayMix(p, stops, request, region.base) && museumAllowed(p, used, places, request) && clusterFitsDay(p, pool, used, hoursToday))
          // With no departure time, the last day may end before the evening: no show or sunset there.
          .filter((p) => !(p.bestTime === "evening" && dayIndex === request.days - 1 && request.departureHour === null))
          .sort((a, b) => {
            const hopA = travel(from, a, request.mode).durationMin;
            const hopB = travel(from, b, request.mode).durationMin;
            const baseHopA = travel(region.base, a, request.mode).durationMin;
            const baseHopB = travel(region.base, b, request.mode).durationMin;
            return candidateScore(b, request, usedCategories, hopB, region.base, baseHopB, usedClusters) - candidateScore(a, request, usedCategories, hopA, region.base, baseHopA, usedClusters) || a.slug.localeCompare(b.slug);
          })[0];
        if (!place) break;
        const hop = travel(from, place, request.mode);
        const hours = visitHours(place);
        const cost = hours + hop.durationMin / 60;
        const backToBase = travel(place, region.base, request.mode).durationMin;
        if (stops.length > 0 && !canCombine(from, place, travel, request) && hop.durationMin > backToBase + travel(from, region.base, request.mode).durationMin) {
          skipped.add(place.slug);
          continue;
        }
        const trial = orderStops([...stops, place], region.base, travel, request.mode, dayDate(request, dayIndex));
        const scheduled = scheduleDay(trial, region.base, dayIndex < request.days - 1 ? region.base : null, request, travel, dayIndex, inbound);
        // Evening experiences run after the daytime sightseeing, so they may use some of the evening as slack.
        const eveningSlack = place.bestTime === "evening" ? 1.5 : 0;
        if (cost > remaining + 0.25 + eveningSlack || !scheduled.feasible) {
          skipped.add(place.slug);
          continue;
        }
        if ((isFullDay(place) || isMajorExcursion(place)) && (transferDay || stops.some((s) => s.kind === "attraction" || isMajorExcursion(s)))) {
          skipped.add(place.slug);
          continue;
        }
        if ((isFullDay(place) || isMajorExcursion(place)) && remaining < hours) {
          skipped.add(place.slug);
          continue;
        }
        stops.push(place);
        used.add(place.slug);
        usedCategories.add(place.category);
        remaining -= cost;
        visit += hours;
        travelMin += hop.durationMin;
        legs.push(`${from.name} to ${place.name}, about ${hop.durationMin} min ${travelProvenanceLabel(hop.verification)}`);
        if (isFullDay(place) || isMajorExcursion(place)) break;
      }

      if (!transferDay && remaining > 1.5 && stops.some((stop) => isMajorExcursion(stop))) {
        const companion = pool
          .filter((place) => !used.has(place.slug) && !isMajorExcursion(place) && !isFullDay(place) && (place.parentSlug === region.base.slug || place.slug === region.base.slug || isLocalHop(region.base, place, travel, request)))
          .sort((a, b) => travel(region.base, a, request.mode).durationMin - travel(region.base, b, request.mode).durationMin || a.slug.localeCompare(b.slug))[0];
        if (companion && fitsDayMix(companion, stops, request, region.base) && museumAllowed(companion, used, places, request) && scheduleDay([...stops, companion], region.base, dayIndex < request.days - 1 ? region.base : null, request, travel, dayIndex, inbound).feasible) {
          stops.push(companion);
          used.add(companion.slug);
          visit += visitHours(companion);
        }
      }

      if (!transferDay && !heavyPreview(stops) && remaining > 1.2) {
        const villageStops = pool
          .filter((place) => !used.has(place.slug) && (place.settlementType === "village" || place.parentSlug === region.base.slug || place.category === "nature"))
          .filter((place) => fitsDayMix(place, stops, request, region.base) && museumAllowed(place, used, places, request))
          .filter((place) => place.parentSlug === region.base.slug || isLocalHop(region.base, place, travel, request) || region.cluster.bases.some((base) => base.slug === place.parentSlug || base.slug === place.slug))
          .sort((a, b) => travel(region.base, a, request.mode).durationMin - travel(region.base, b, request.mode).durationMin || a.slug.localeCompare(b.slug));
        const villageStop = villageStops.find((place) => scheduleDay([...stops, place], region.base, dayIndex < request.days - 1 ? region.base : null, request, travel, dayIndex, inbound).feasible);
        if (villageStop) {
          stops.push(villageStop);
          used.add(villageStop.slug);
          remaining -= visitHours(villageStop);
          const child = pool.find((place) => !used.has(place.slug) && place.parentSlug === villageStop.slug && !isMajorExcursion(place) && fitsDayMix(place, stops, request, region.base) && museumAllowed(place, used, places, request));
          if (child && scheduleDay([...stops, child], region.base, dayIndex < request.days - 1 ? region.base : null, request, travel, dayIndex, inbound).feasible) {
            stops.push(child);
            used.add(child.slug);
          }
        }
      }

      const heavyExcursion = stops.some((stop) => isMajorExcursion(stop) || isFullDay(stop));
      if (stops.length < 2 && remaining > 2 && !transferDay && dayIndex !== request.days - 1 && !heavyExcursion) {
        const extra = pool
          .filter((place) => !used.has(place.slug) && !isFullDay(place) && fitsDayMix(place, stops, request, region.base) && museumAllowed(place, used, places, request) && dayTripFits(region.base, place, travel, request, hoursToday))
          .sort((a, b) => {
            const baseHopA = travel(region.base, a, request.mode).durationMin;
            const baseHopB = travel(region.base, b, request.mode).durationMin;
            return candidateScore(b, request, usedCategories, baseHopB, region.base, baseHopB) - candidateScore(a, request, usedCategories, baseHopA, region.base, baseHopA) || a.slug.localeCompare(b.slug);
          })[0];
        if (extra) {
          const hop = travel(stops.at(-1) ?? region.base, extra, request.mode);
          if (scheduleDay([...stops, extra], region.base, dayIndex < request.days - 1 ? region.base : null, request, travel, dayIndex, inbound).feasible) {
            stops.push(extra);
            used.add(extra.slug);
            visit += visitHours(extra);
            travelMin += hop.durationMin;
            legs.push(`${region.base.name} to ${extra.name}, about ${hop.durationMin} min ${travelProvenanceLabel(hop.verification)}`);
          }
        }
      }

      if (!restDay && moving && stops.length === 0 && previousStay) {
        const nextBase = region.base;
        const corridor = places
          .filter((place) => !used.has(place.slug) && allowed(place, request) && place.kind === "attraction")
          .filter((place) => liesOnCorridor(previousStay!, place, nextBase, travel, request.mode))
          .sort((a, b) => travel(previousStay!, a, request.mode).durationMin - travel(previousStay!, b, request.mode).durationMin || a.slug.localeCompare(b.slug))[0];
        if (corridor && museumAllowed(corridor, used, places, request) && inbound / 60 + visitHours(corridor) <= dayCapacity(request, dayIndex) + 0.5) {
          stops.push(corridor);
          used.add(corridor.slug);
          visit += visitHours(corridor);
        }
      }

      if (stops.length === 0 && !restDay) {
        const fallback = pool.find((place) => !used.has(place.slug) && fitsDayMix(place, stops, request, region.base) && museumAllowed(place, used, places, request));
        const earlyDeparture = dayIndex === request.days - 1 && request.departureHour !== null && request.departureHour <= 12;
        const practicalLastDay = dayIndex === request.days - 1 && request.departureHour === null;
        if (fallback && !earlyDeparture && !practicalLastDay) {
          const hop = travel(region.base, fallback, request.mode);
          stops.push(fallback);
          used.add(fallback.slug);
          visit = Math.min(visitHours(fallback), dayCapacity(request, dayIndex));
          travelMin += hop.durationMin;
          legs.push(`${region.base.name} to ${fallback.name}, about ${hop.durationMin} min ${travelProvenanceLabel(hop.verification)}`);
        } else {
          stops.push(region.base);
          used.add(region.base.slug);
          visit = Math.min(transferDay ? 1.5 : 3, dayCapacity(request, dayIndex));
        }
      }

      const village = stops.find((stop) => stop.kind === "destination" && (stop.settlementType === "village" || stop.slug === region.base.slug));
      if (village && !stops.some((stop) => isMajorExcursion(stop))) {
        const child = pool.find((place) => !used.has(place.slug) && place.parentSlug === village.slug && !isMajorExcursion(place) && !isFullDay(place) && fitsDayMix(place, stops, request, region.base) && museumAllowed(place, used, places, request));
        if (child && scheduleDay([...stops, child], region.base, dayIndex < request.days - 1 ? region.base : null, request, travel, dayIndex, inbound).feasible) {
          stops.push(child);
          used.add(child.slug);
        }
      }

      if (!transferDay) addRelatedPartners(stops, pool, used, request, travel, region.base, dayIndex, inbound, places);
      const ordered = groupRelated(orderStops(stops, region.base, travel, request.mode, dayDate(request, dayIndex)), (p) => p);
      stops.splice(0, stops.length, ...ordered);
      const stay = dayIndex < request.days - 1 ? region.base : null;
      const scheduled = scheduleDay(stops, region.base, stay, request, travel, dayIndex, inbound);
      travelMin = scheduled.travelMin;
      visit = scheduled.visitHours || visit;
      if (transferDay) visit = Math.min(visit, 2.5);
      const lastStop = stops.at(-1) ?? region.base;
      const returnHop = stay && lastStop.slug !== stay.slug ? travel(lastStop, stay, request.mode) : null;
      if (returnHop && stay) legs.push(`${lastStop.name} to ${stay.name}, about ${returnHop.durationMin} min ${travelProvenanceLabel(returnHop.verification)}`);
      const hopLabels = [
        ...(moving && previousStay ? [travel(previousStay, region.base, request.mode)] : []),
        ...stops.map((stop, index) => travel(index === 0 ? region.base : stops[index - 1], stop, request.mode)),
        ...(returnHop ? [returnHop] : []),
      ];
      const provenance = travelProvenanceLabel(weakestVerification(hopLabels));
      const noteParts = [
        `${region.cluster.name}, based in ${region.base.name}.`,
        travelMin ? `About ${travelMin} min of ${provenance} travel, including the return to the overnight stay when there is one.` : "Local day with little travel.",
      ];
      if (legs.length) noteParts.push(`Travel: ${legs.join("; ")}.`);
      if (dayIndex === 0) noteParts.push("Arrival day kept lighter.");
      if (dayIndex === request.days - 1) noteParts.push("Departure day kept practical.");
      if (transferDay) noteParts.push("This is mainly a travel day between bases.");
      if (stops.some((s) => isFullDay(s) && s.kind === "attraction")) noteParts.push("One major excursion takes most of the day.");
      if (stops.length) {
        const morning = stops.slice(0, Math.ceil(stops.length / 2)).map((s) => s.name).join(", ");
        const afternoon = stops.slice(Math.ceil(stops.length / 2)).map((s) => s.name).join(", ");
        noteParts.push(afternoon ? `Morning: ${morning}. Afternoon: ${afternoon}.` : `Morning: ${morning}.`);
      } else if (restDay) {
        noteParts.push(
          dayIndex === 0
            ? `You arrive in the evening: travel to ${region.base.name}, check in and rest. No sightseeing is planned.`
            : "You leave in the morning: allow time to check out and reach your departure point. No sightseeing is planned.",
        );
      } else {
        noteParts.push(`Free time in ${region.base.name}. No unused curated stop was reachable without repeating an earlier visit.`);
      }
      if (request.month && stops.some((s) => seasonBand(s, request.month) === "acceptable" || seasonBand(s, request.month) === "avoid")) {
        noteParts.push("Season and weather can change outdoor plans; operating times are unverified.");
      }
      if (stops.length && !scheduled.hoursKnown) {
        noteParts.push(
          scheduled.hoursRecorded
            ? `Opening hours are recorded for ${scheduled.hoursRecorded} of ${stops.length} stops; the rest were not assumed.`
            : "Opening hours are unknown and were not assumed.",
        );
      }
      if (scheduled.outsideHours.length) {
        noteParts.push(`Check opening hours: ${scheduled.outsideHours.map((s) => s.name).join(", ")} may be closed or closing at the planned time.`);
      }
      if (!request.startDate) {
        const closures = stops.flatMap((s) => {
          const days = weeklyClosures(s.openingHours);
          return days.length && days.length < 7 ? [`${s.name} is closed on ${days.map((d) => `${d}s`).join(" and ")}`] : [];
        });
        if (closures.length) noteParts.push(`Set travel dates so ATLAS can avoid closed days: ${closures.join("; ")}.`);
      }
      if (stops.some((stop) => isWeatherSensitive(stop) && (isFullDay(stop) || isMajorExcursion(stop)))) {
        noteParts.push(`Weather and visibility can change this excursion. Swapping it with another day based in ${region.base.name} is a planning recommendation, not a forecast.`);
      }
      if (!scheduled.feasible) noteParts.push("This day may run long once return travel is included.");

      days.push({
        dayIndex,
        regionName: region.cluster.name,
        base: region.base,
        start,
        stops,
        stay,
        travelMin,
        visitHours: visit,
        note: noteParts.join(" "),
      });
      previousStay = stay;
      dayIndex++;
    }
  }

  while (days.length < request.days) {
    const last = days.at(-1);
    const base = last?.base ?? regions[0]?.base;
    if (!base) break;
    const filler = places.find(
      (place) =>
        place.countryCode === base.countryCode &&
        !place.openData &&
        !/airport/i.test(place.slug) &&
        !/airport/i.test(place.name) &&
        !used.has(place.slug) &&
        allowed(place, request) &&
        !isGeographicLandmark(place) &&
        museumAllowed(place, used, places, request) &&
        dayTripFits(base, place, travel, request, 7),
    );
    if (filler) used.add(filler.slug);
    days.push({
      dayIndex: days.length,
      regionName: last?.regionName ?? base.region,
      base,
      start: last?.stay ?? base,
      stops: filler ? [filler] : [base],
      stay: days.length < request.days - 1 ? base : null,
      travelMin: filler ? travel(base, filler, request.mode).durationMin : 0,
      visitHours: filler ? Math.min(visitHours(filler), 3) : 0,
      note: filler ? `A lighter day from ${base.name}, visiting ${filler.name}.` : `Free time in ${base.name}.`,
    });
  }

  attachClusterCompanions(days, places, used, request, travel);
  return keepWeatherSwapDays(days);
}

function attachClusterCompanions(
  days: DayPlan[],
  places: Place[],
  used: Set<string>,
  request: InterpretedRequest,
  travel: TravelLookup,
): void {
  for (const day of days) {
    const clusters = [...new Set(day.stops.map((stop) => stop.cluster).filter((cluster): cluster is string => Boolean(cluster)))];
    if (clusters.length !== 1) continue;
    const companions = places
      .filter((place) => place.cluster === clusters[0] && !used.has(place.slug) && allowed(place, request) && fitsDayMix(place, day.stops, request, day.base) && museumAllowed(place, used, places, request))
      .sort((a, b) => destinationSignificance(b) - destinationSignificance(a) || a.slug.localeCompare(b.slug));
    for (const companion of companions) {
      const trial = orderStops([...day.stops, companion], day.base, travel, request.mode, dayDate(request, day.dayIndex));
      const scheduled = scheduleDay(trial, day.base, day.stay, request, travel, day.dayIndex, 0);
      if (!scheduled.feasible) continue;
      day.stops = trial;
      day.visitHours = scheduled.visitHours;
      day.travelMin = scheduled.travelMin;
      used.add(companion.slug);
    }
  }
}

/**
 * Adds attractions that belong with today's stops (same complex, or usually visited together on a shared
 * ticket) when they fit, so a site isn't split across days.
 */
function addRelatedPartners(
  stops: Place[],
  pool: Place[],
  used: Set<string>,
  request: InterpretedRequest,
  travel: TravelLookup,
  base: Place,
  dayIndex: number,
  inbound: number,
  places: Place[],
): void {
  const stay = dayIndex < request.days - 1 ? base : null;
  const capacity = dayCapacity(request, dayIndex);
  for (const stop of [...stops]) {
    const partners = pool.filter((p) => !used.has(p.slug) && allowed(p, request) && !isMajorExcursion(p) && relationBetween(stop, p) !== null && museumAllowed(p, used, places, request));
    for (const partner of partners) {
      const trial = orderStops([...stops, partner], base, travel, request.mode, dayDate(request, dayIndex));
      const schedule = scheduleDay(trial, base, stay, request, travel, dayIndex, inbound);
      if (!schedule.feasible || schedule.visitHours + schedule.travelMin / 60 > capacity + 0.5) continue;
      stops.push(partner);
      used.add(partner.slug);
    }
  }
}

function heavyPreview(stops: Place[]): boolean {
  return stops.some((stop) => isMajorExcursion(stop) || isFullDay(stop));
}

function keepWeatherSwapDays(days: DayPlan[]): DayPlan[] {
  const next = days.map((day) => ({ ...day, stops: [...day.stops] }));
  for (let i = 0; i < next.length; i++) {
    const day = next[i];
    const sensitive = day.stops.some((stop) => isWeatherSensitive(stop) && (isFullDay(stop) || isMajorExcursion(stop)));
    if (!sensitive) continue;
    const sameBase = next.filter((other) => other.base.slug === day.base.slug && other.dayIndex !== day.dayIndex && other.stay?.slug === day.base.slug);
    const alternative = sameBase.find(
      (other) =>
        other.start.slug === other.base.slug &&
        other.dayIndex > 0 &&
        other.dayIndex < days.length - 1 &&
        !other.stops.some((stop) => isMajorExcursion(stop) || isFullDay(stop)),
    );
    if (day.start.slug !== day.base.slug) continue;
    if (!alternative) continue;
    if (day.dayIndex > alternative.dayIndex && day.stay?.slug === day.base.slug) {
      const swap = { stops: day.stops, travelMin: day.travelMin, visitHours: day.visitHours, note: day.note };
      day.stops = alternative.stops;
      day.travelMin = alternative.travelMin;
      day.visitHours = alternative.visitHours;
      day.note = `${alternative.note} This day is the easier alternative if the mountain excursion needs to move.`;
      alternative.stops = swap.stops;
      alternative.travelMin = swap.travelMin;
      alternative.visitHours = swap.visitHours;
      alternative.note = `${swap.note} Day ${day.dayIndex + 1} can take this excursion if weather or visibility is better. This swap is a planning recommendation, not a forecast.`;
    } else {
      day.note = `${day.note} Day ${alternative.dayIndex + 1} is a compatible alternative at the same base. This swap is a planning recommendation, not a forecast.`;
    }
  }
  return next;
}
