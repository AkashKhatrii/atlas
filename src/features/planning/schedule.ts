import { addDays, earliestFit, hoursOn } from "@/lib/opening-hours";
import type { Place } from "@/types/domain";
import { MEAL_HOURS } from "./feasibility";
import { isFullDay, visitHours } from "./metadata";
import type { InterpretedRequest, TravelLookup } from "./types";

export interface ScheduledStop {
  place: Place;
  arriveMin: number;
  departMin: number;
  travelFromPrevMin: number;
}

export interface DaySchedule {
  stops: ScheduledStop[];
  travelMin: number;
  visitHours: number;
  returnMin: number;
  mealIncluded: boolean;
  feasible: boolean;
  hoursKnown: boolean;
  /** Stops with recorded hours. */
  hoursRecorded: number;
  /** Stops that are closed that day or can't be visited within their hours. */
  outsideHours: Place[];
  /** Minutes after midnight when the day ends, including the return to the stay. */
  finishMin: number;
  /** End of the comfortable day window for this pace. */
  windowEndMin: number;
}

const LUNCH_FROM = 11 * 60 + 45;

/** The calendar date of a planned day, when the trip has a start date. */
export const dayDate = (request: Pick<InterpretedRequest, "startDate">, dayIndex: number) =>
  request.startDate ? addDays(request.startDate, dayIndex) : null;

function dayWindow(request: InterpretedRequest, dayIndex: number): { start: number; end: number } {
  let start = 9 * 60;
  let end = request.pace === "relaxed" ? 18 * 60 : request.pace === "packed" ? 20 * 60 : 19 * 60;
  if (dayIndex === 0 && request.arrivalHour !== null) start = Math.max(start, Math.round(request.arrivalHour * 60) + 45);
  if (dayIndex === request.days - 1 && request.departureHour !== null) end = Math.min(end, Math.round(request.departureHour * 60) - 90);
  if (end - start < 90) end = start + 90;
  return { start, end };
}

/** Builds a timed route. Recorded opening hours are respected; unknown hours are not assumed. */
export function scheduleDay(
  stops: Place[],
  startPlace: Place,
  endPlace: Place | null,
  request: InterpretedRequest,
  travel: TravelLookup,
  dayIndex: number,
  inboundMin = 0,
): DaySchedule {
  const baseWindow = dayWindow(request, dayIndex);
  // Shows, sunsets and desert trips run into the evening, so they may use a later finish.
  const window = stops.some((stop) => stop.bestTime === "evening")
    ? { ...baseWindow, end: Math.max(baseWindow.end, 21 * 60) }
    : baseWindow;
  let cursor = window.start + inboundMin;
  let travelMin = inboundMin;
  let visit = 0;
  const scheduled: ScheduledStop[] = [];
  const needsMeal = window.end - window.start >= 6 * 60 && stops.some((stop) => visitHours(stop) >= 2 || isFullDay(stop));
  let mealIncluded = false;
  const date = dayDate(request, dayIndex);
  const outsideHours: Place[] = [];

  for (const place of stops) {
    // Seen inside its parent's visit: no travel or time of its own.
    if (place.partOf && stops.some((stop) => stop.slug === place.partOf)) {
      scheduled.push({ place, arriveMin: cursor, departMin: cursor, travelFromPrevMin: 0 });
      continue;
    }
    const from = scheduled.at(-1)?.place ?? startPlace;
    const hop = travel(from, place, request.mode).durationMin;
    // Lunch is taken once the morning is done, as in the day timeline, however late that is.
    if (!mealIncluded && needsMeal && cursor >= LUNCH_FROM) {
      cursor += Math.round(MEAL_HOURS * 60);
      mealIncluded = true;
    }
    // Wandering a town whose own sights are also planned is a short, flexible block (as in the timeline).
    const hours = place.kind === "destination" && stops.some((s) => s.parentSlug === place.slug) ? Math.min(visitHours(place), 1.5) : visitHours(place);
    const minutes = Math.round(hours * 60);
    let arrive = cursor + hop;
    const open = hoursOn(place.openingHours, date);
    if (open) {
      const fit = earliestFit(open, arrive, minutes);
      if (fit) arrive = fit.start;
      else outsideHours.push(place);
    }
    const depart = arrive + minutes;
    scheduled.push({ place, arriveMin: arrive, departMin: depart, travelFromPrevMin: hop });
    travelMin += hop;
    visit += hours;
    cursor = depart;
  }

  if (!mealIncluded && needsMeal && cursor < window.end) {
    cursor += Math.round(MEAL_HOURS * 60);
    mealIncluded = true;
  }

  const last = scheduled.at(-1)?.place ?? startPlace;
  const returnMin = endPlace ? travel(last, endPlace, request.mode).durationMin : 0;
  travelMin += returnMin;
  const finish = cursor + returnMin;
  return {
    stops: scheduled,
    travelMin,
    visitHours: visit,
    returnMin,
    mealIncluded,
    feasible: finish <= window.end + 20 && outsideHours.length === 0,
    hoursKnown: stops.every((stop) => Boolean(stop.openingHours) || stop.kind === "destination"),
    hoursRecorded: stops.filter((stop) => stop.openingHours).length,
    outsideHours,
    finishMin: finish,
    windowEndMin: window.end,
  };
}

/** Latest start that still fits the visit on that day, for places that close early. */
function deadline(place: Place, date: string | null): number {
  const open = hoursOn(place.openingHours, date);
  if (open?.status !== "open") return Infinity;
  const [openAt, close] = open.ranges.at(-1)!;
  const latest = close - Math.min(Math.round(visitHours(place) * 60), close - openAt);
  return latest < 15 * 60 ? latest : Infinity;
}

/**
 * Orders stops by cheapest insertion from the day's start, using the travel lookup.
 * Places that close early go first; evening experiences go last.
 */
export function orderStops(
  stops: Place[],
  start: Place,
  travel: TravelLookup,
  mode: InterpretedRequest["mode"],
  date: string | null = null,
): Place[] {
  if (stops.length <= 1) return stops;
  const remaining = [...stops];
  const ordered: Place[] = [];
  let current = start;
  while (remaining.length) {
    remaining.sort(
      (a, b) => travel(current, a, mode).durationMin - travel(current, b, mode).durationMin || a.slug.localeCompare(b.slug),
    );
    const next = remaining.shift()!;
    ordered.push(next);
    current = next;
  }
  const early = ordered.filter((p) => p.bestTime !== "evening" && deadline(p, date) < Infinity).sort((a, b) => deadline(a, date) - deadline(b, date));
  const daytime = ordered.filter((p) => p.bestTime !== "evening" && deadline(p, date) === Infinity);
  return [...early, ...daytime, ...ordered.filter((p) => p.bestTime === "evening")];
}
