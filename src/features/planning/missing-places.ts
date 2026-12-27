import { matchesExclusion } from "@/features/ai/planner/repair";
import { newStop } from "@/features/itineraries/operations";
import { parseInstructions } from "@/features/itineraries/timeline";
import type { Trip, TripDay, TripStop } from "@/features/itineraries/types";
import { addDays, hoursOn } from "@/lib/opening-hours";
import type { Place } from "@/types/domain";
import { dayCapacity } from "./days";
import { visitHours } from "./metadata";
import { dayDate, scheduleDay } from "./schedule";
import { createTravelLookup, maxDayTripMin } from "./travel";
import type { InterpretedRequest, TravelLookup } from "./types";
import type { Pace } from "@/features/itineraries/draft";

export interface MissingPlace {
  slug: string;
  name: string;
  why: string;
  fromSlug: string;
  fromName: string;
  headline: boolean;
}

export interface MissingPlacement {
  slug: string;
  dayIndex: number;
  dropSlug?: string;
}

export interface MissingFitResult {
  trip: Trip;
  added: string[];
  dropped: { slug: string; name: string; why: string }[];
  rejected: { slug: string; name: string; why: string }[];
}

const PACE_HOURS = {
  relaxed: 6.5 - 1.2,
  balanced: 8 - 0.8,
  packed: 9.5 - 0.5,
} as const;

function firstSentence(text: string): string {
  const trimmed = text.trim();
  const match = /^(.+?[.!?])(?:\s|$)/.exec(trimmed);
  return (match?.[1] ?? trimmed).slice(0, 220);
}

export function tripPace(trip: Trip): Pace {
  const parsed = parseInstructions([trip.instructions]);
  if (parsed.relaxed) return "relaxed";
  if (parsed.packed) return "packed";
  return "balanced";
}

function placeMap(places: readonly Place[]): Map<string, Place> {
  return new Map(places.map((place) => [place.slug, place]));
}

function overnightSlugs(trip: Trip): string[] {
  const slugs: string[] = [];
  for (const day of trip.days) {
    if (day.stay && !slugs.includes(day.stay)) slugs.push(day.stay);
  }
  return slugs;
}

function onTrip(trip: Trip): Set<string> {
  const slugs = new Set<string>();
  for (const day of trip.days) {
    if (day.stay) slugs.add(day.stay);
    for (const stop of day.stops) slugs.add(stop.placeSlug);
  }
  return slugs;
}

function tripCountries(trip: Trip, bySlug: Map<string, Place>): Set<string> {
  const countries = new Set<string>();
  for (const slug of onTrip(trip)) {
    const place = bySlug.get(slug);
    if (place) countries.add(place.countryCode);
  }
  return countries;
}

function dayBaseSlug(trip: Trip, dayIndex: number): string | null {
  if (dayIndex > 0 && trip.days[dayIndex - 1]?.stay) return trip.days[dayIndex - 1]!.stay!;
  return trip.days[dayIndex]?.stay ?? overnightSlugs(trip)[0] ?? null;
}

/** Morning city and tonight's city. A transfer day can sightsee from either. */
function dayAnchors(trip: Trip, dayIndex: number, bySlug: Map<string, Place>): Place[] {
  const slugs = [dayBaseSlug(trip, dayIndex), trip.days[dayIndex]?.stay ?? null];
  const anchors: Place[] = [];
  for (const slug of slugs) {
    const place = slug ? bySlug.get(slug) : undefined;
    if (place && !anchors.some((anchor) => anchor.slug === place.slug)) anchors.push(place);
  }
  return anchors;
}

function nearestAnchor(stop: Place, anchors: Place[], travel: TravelLookup, mode: Trip["defaultMode"]): { anchor: Place; minutes: number } | null {
  let best: { anchor: Place; minutes: number } | null = null;
  for (const anchor of anchors) {
    const minutes = travel(anchor, stop, mode).durationMin;
    if (!best || minutes < best.minutes) best = { anchor, minutes };
  }
  return best;
}

function hostStay(place: Place, stays: Place[], travel: TravelLookup, pace: Pace, mode: Trip["defaultMode"]): Place | null {
  const parent = stays.find((stay) => stay.slug === place.parentSlug || stay.slug === place.slug);
  if (parent) return parent;
  const limit = maxDayTripMin(pace);
  let best: { stay: Place; minutes: number } | null = null;
  for (const stay of stays) {
    const minutes = travel(stay, place, mode).durationMin;
    if (minutes <= limit && (!best || minutes < best.minutes)) best = { stay, minutes };
  }
  return best?.stay ?? null;
}

function eligible(
  place: Place,
  trip: Trip,
  bySlug: Map<string, Place>,
  stays: Place[],
  travel: TravelLookup,
  used: Set<string>,
): Place | null {
  if (place.kind === "destination" || place.partOf) return null;
  if (used.has(place.slug)) return null;
  if (!tripCountries(trip, bySlug).has(place.countryCode)) return null;
  if (matchesExclusion(place, trip.preferences?.exclusions ?? [])) return null;
  return hostStay(place, stays, travel, tripPace(trip), trip.defaultMode);
}

export function headlineMissingPlaces(trip: Trip, places: readonly Place[]): MissingPlace[] {
  const bySlug = placeMap(places);
  const travel = createTravelLookup();
  const stays = overnightSlugs(trip)
    .map((slug) => bySlug.get(slug))
    .filter((place): place is Place => Boolean(place));
  if (!stays.length) return [];
  const used = onTrip(trip);
  const missing: MissingPlace[] = [];
  for (const place of places) {
    if (place.editorialPriority !== 1) continue;
    const host = eligible(place, trip, bySlug, stays, travel, used);
    if (!host) continue;
    missing.push({
      slug: place.slug,
      name: place.name,
      why: firstSentence(place.summary),
      fromSlug: host.slug,
      fromName: host.name,
      headline: true,
    });
  }
  return missing;
}

export function mergeMissingExtras(
  headlines: MissingPlace[],
  extras: { slug: string; why: string }[],
  trip: Trip,
  places: readonly Place[],
): MissingPlace[] {
  const bySlug = placeMap(places);
  const travel = createTravelLookup();
  const stays = overnightSlugs(trip)
    .map((slug) => bySlug.get(slug))
    .filter((place): place is Place => Boolean(place));
  const used = onTrip(trip);
  const listed = new Set(headlines.map((place) => place.slug));
  const merged = [...headlines];
  for (const extra of extras) {
    if (merged.length >= headlines.length + 6) break;
    if (listed.has(extra.slug)) continue;
    const place = bySlug.get(extra.slug);
    if (!place) continue;
    const host = eligible(place, trip, bySlug, stays, travel, used);
    if (!host) continue;
    const why = extra.why.trim().slice(0, 220);
    if (!why) continue;
    listed.add(place.slug);
    merged.push({
      slug: place.slug,
      name: place.name,
      why,
      fromSlug: host.slug,
      fromName: host.name,
      headline: false,
    });
  }
  return merged;
}

function requestFor(trip: Trip): InterpretedRequest {
  const pace = tripPace(trip);
  return {
    countries: [],
    days: trip.days.length,
    startDate: trip.startDate,
    travelers: trip.travelers,
    mode: trip.defaultMode,
    pace,
    interests: [],
    month: trip.startDate ? Number(trip.startDate.slice(5, 7)) : null,
    arrival: null,
    departure: null,
    arrivalHour: null,
    departureHour: null,
    stayStyle: "flexible",
    walkingTolerance: "moderate",
    visitAllCountries: false,
    assumptions: [],
  };
}

function protectedStop(stop: TripStop): boolean {
  return Boolean(stop.userAdded || stop.reservation?.confirmed);
}

function dayPlaces(day: TripDay, bySlug: Map<string, Place>): Place[] {
  return day.stops.map((stop) => bySlug.get(stop.placeSlug)).filter((place): place is Place => Boolean(place));
}

function dayCheck(
  trip: Trip,
  dayIndex: number,
  bySlug: Map<string, Place>,
  travel: TravelLookup,
): { ok: boolean; tooFull: boolean; why: string } {
  const request = requestFor(trip);
  const day = trip.days[dayIndex];
  if (!day) return { ok: false, tooFull: false, why: "That day is not on the trip." };
  const anchors = dayAnchors(trip, dayIndex, bySlug);
  const start = anchors[0];
  if (!start) return { ok: false, tooFull: false, why: "That day has no overnight city to visit from." };
  const endSlug = day.stay ?? (dayIndex === trip.days.length - 1 ? trip.departureSlug ?? start.slug : dayBaseSlug(trip, dayIndex + 1));
  const end = endSlug ? bySlug.get(endSlug) ?? null : null;
  const stops = dayPlaces(day, bySlug);
  const date = trip.startDate ? addDays(trip.startDate, dayIndex) : dayDate(request, dayIndex);
  for (const stop of stops) {
    const nearest = nearestAnchor(stop, anchors, travel, trip.defaultMode);
    if (!nearest || nearest.minutes > maxDayTripMin(request.pace)) {
      return { ok: false, tooFull: false, why: `${stop.name} is too far from ${nearest?.anchor.name ?? start.name} for this day's travel.` };
    }
    const open = hoursOn(stop.openingHours, date);
    if (open?.status === "closed") {
      return { ok: false, tooFull: false, why: `${stop.name} is closed that day.` };
    }
  }
  const scheduleStart =
    stops.length > 0
      ? nearestAnchor(stops[0]!, anchors, travel, trip.defaultMode)?.anchor ?? start
      : (end ?? start);
  const schedule = scheduleDay(stops, scheduleStart, end, request, travel, dayIndex);
  if (schedule.outsideHours.length) {
    return { ok: false, tooFull: false, why: `${schedule.outsideHours[0]!.name} cannot be visited within its opening hours.` };
  }
  const capacity =
    trip.days.length > 1 && (dayIndex === 0 || dayIndex === trip.days.length - 1)
      ? dayCapacity(request, dayIndex)
      : PACE_HOURS[request.pace];
  const load = stops.reduce((sum, stop) => sum + visitHours(stop), 0);
  const tooFull = load > capacity + 0.05 || !schedule.feasible;
  if (tooFull) {
    return { ok: false, tooFull: true, why: "That day would be too full for this trip's pace." };
  }
  return { ok: true, tooFull: false, why: "" };
}

export function applyMissingPlaces(
  trip: Trip,
  places: readonly Place[],
  proposal: { placements: MissingPlacement[] },
): MissingFitResult {
  const bySlug = placeMap(places);
  const travel = createTravelLookup();
  const next: Trip = structuredClone(trip);
  const added: string[] = [];
  const dropped: MissingFitResult["dropped"] = [];
  const rejected: MissingFitResult["rejected"] = [];
  const used = onTrip(next);

  for (const placement of proposal.placements) {
    const place = bySlug.get(placement.slug);
    const name = place?.name ?? placement.slug;
    if (!place || place.kind === "destination" || place.partOf) {
      rejected.push({ slug: placement.slug, name, why: "That place is not a catalogue stop ATLAS can add." });
      continue;
    }
    if (used.has(place.slug)) {
      rejected.push({ slug: place.slug, name, why: "That place is already on the trip." });
      continue;
    }
    if (matchesExclusion(place, next.preferences?.exclusions ?? [])) {
      rejected.push({ slug: place.slug, name, why: "That place is excluded by the trip preferences." });
      continue;
    }
    if (placement.dayIndex < 0 || placement.dayIndex >= next.days.length) {
      rejected.push({ slug: place.slug, name, why: "The planner chose a day that is not on the trip." });
      continue;
    }

    const dayOrder = [placement.dayIndex, ...next.days.map((_, index) => index).filter((index) => index !== placement.dayIndex)];
    let placed = false;
    let lastWhy = "That place could not be fitted onto the trip.";

    for (const dayIndex of dayOrder) {
      const day = next.days[dayIndex]!;
      const snapshot = structuredClone(day);
      day.stops.push(newStop(place.slug));
      const withPlace = dayCheck(next, dayIndex, bySlug, travel);
      if (withPlace.ok) {
        used.add(place.slug);
        added.push(place.slug);
        placed = true;
        break;
      }

      const dropSlug = dayIndex === placement.dayIndex ? placement.dropSlug : undefined;
      const dropStop = dropSlug ? day.stops.find((stop) => stop.placeSlug === dropSlug && stop.placeSlug !== place.slug) : undefined;
      const canDrop = Boolean(dropStop) && !protectedStop(dropStop!) && withPlace.tooFull;

      if (canDrop && dropStop) {
        day.stops = day.stops.filter((stop) => stop.id !== dropStop.id);
        const afterDrop = dayCheck(next, dayIndex, bySlug, travel);
        if (afterDrop.ok) {
          const droppedPlace = bySlug.get(dropStop.placeSlug);
          used.delete(dropStop.placeSlug);
          used.add(place.slug);
          added.push(place.slug);
          dropped.push({
            slug: dropStop.placeSlug,
            name: droppedPlace?.name ?? dropStop.placeSlug,
            why: `${droppedPlace?.name ?? dropStop.placeSlug} was left out so ${place.name} could fit without overfilling the day.`,
          });
          placed = true;
          break;
        }
      }

      next.days[dayIndex] = snapshot;
      lastWhy = withPlace.why || lastWhy;
    }

    if (!placed) {
      rejected.push({
        slug: place.slug,
        name,
        why: lastWhy,
      });
    }
  }

  for (let dayIndex = 0; dayIndex < next.days.length; dayIndex++) {
    const before = trip.days[dayIndex]?.stops.map((stop) => stop.placeSlug).join(",") ?? "";
    const after = next.days[dayIndex]!.stops.map((stop) => stop.placeSlug).join(",");
    if (before === after) continue;
    const day = next.days[dayIndex]!;
    const base = dayBaseSlug(next, dayIndex);
    const baseName = (base && bySlug.get(base)?.name) || "Day";
    const names = day.stops.map((stop) => bySlug.get(stop.placeSlug)?.name).filter((name): name is string => Boolean(name));
    const summary = `${baseName}: ${names.join(", ") || "free day"}.`;
    day.summary = summary;
    if (day.aiNote) day.aiNote = summary;
  }

  return { trip: { ...next, updatedAt: new Date().toISOString() }, added, dropped, rejected };
}

export function extraCandidates(trip: Trip, places: readonly Place[], headlines: MissingPlace[]): { slug: string; name: string; parentSlug?: string }[] {
  const bySlug = placeMap(places);
  const travel = createTravelLookup();
  const stays = overnightSlugs(trip)
    .map((slug) => bySlug.get(slug))
    .filter((place): place is Place => Boolean(place));
  const used = onTrip(trip);
  const listed = new Set(headlines.map((place) => place.slug));
  return places
    .filter((place) => (place.editorialPriority ?? 9) <= 2 && !listed.has(place.slug) && eligible(place, trip, bySlug, stays, travel, used))
    .sort((a, b) => (a.editorialPriority ?? 9) - (b.editorialPriority ?? 9) || b.popularity - a.popularity)
    .slice(0, 24)
    .map((place) => ({ slug: place.slug, name: place.name, parentSlug: place.parentSlug }));
}
