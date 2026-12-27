import { relationBetween } from "@/features/planning/experiences";
import { visitHours } from "@/features/planning/metadata";
import { diningAreasNear } from "@/features/research";
import type { Journey, JourneyBasis, TransportMode } from "@/features/transport/types";
import { INTERCITY_KM } from "@/features/transport/totals";
import type { Place } from "@/types/domain";
import { haversineKm } from "@/lib/geo";
import { earliestFit, hoursOn, weekdayName } from "@/lib/opening-hours";
import { formatDuration } from "@/lib/units";
import type { DayItem, LegKind, MealKind, NightStay, RestaurantPick, TravelMode, Trip, TripLeg, TripStop } from "./types";

/**
 * Builds the chronological plan for one day: check-out, travel, visits, meals, free time, evening and
 * check-in, with planned times, conflicts and practical advice. Pure and deterministic.
 *
 * Accuracy rules: travel times come only from routed legs (an unrouted leg gets a labelled planning
 * buffer); visit lengths come from the traveller, then catalogue guidance, then a labelled default;
 * opening hours are checked against the recorded weekly schedule for the day's date (or, undated, the
 * widest recorded window); an editorial label is only used when it is a single parseable daily range.
 */

/** Place fields the timeline reads. Summaries work; full details add hours, durations and tips. */
export type TimelinePlace = Pick<Place, "slug" | "name" | "category" | "kind" | "coordinates"> & {
  countryCode?: string;
} & Partial<
    Pick<
      Place,
      | "settlementType"
      | "recommendedDuration"
      | "openingHours"
      | "admission"
      | "tips"
      | "highlights"
      | "summary"
      | "religious"
      | "closedUntil"
      | "closureNote"
      | "walkingIntensity"
      | "indoorOutdoor"
      | "bestTime"
      | "bestSeason"
      | "popularity"
      | "editorialPriority"
      | "facts"
      | "parentSlug"
      | "partOf"
      | "complex"
      | "combinedWith"
      | "sameAs"
      | "timedEntry"
      | "components"
    >
  >;

export interface TimelineLeg {
  leg: TripLeg;
  route?: {
    durationMin: number;
    distanceKm: number;
    verification: "live" | "demo";
    transfers?: number;
    /** Door-to-door breakdown from the canonical transport model. */
    journey?: Journey;
    basis?: JourneyBasis;
  };
}

export type Section = "morning" | "lunch" | "afternoon" | "evening";
export type Pace = "relaxed" | "balanced" | "packed";

interface ItemBase {
  id: string;
  /** Minutes after midnight. */
  start: number;
  end: number;
  section: Section;
}

export type TimelineItem =
  | (ItemBase & { type: "checkout" | "checkin"; staySlug: string; stayName: string; untimed?: boolean })
  /** Dropping bags at the new base after an intercity transfer, before sightseeing. */
  | (ItemBase & { type: "luggage"; staySlug: string; stayName: string })
  | (ItemBase & {
      type: "travel";
      legKey: string;
      kind: LegKind;
      toStopId?: string;
      mode: TravelMode;
      /** Door-to-door minutes. Null while the leg is not routed; the slot then uses a labelled planning buffer. */
      durationMin: number | null;
      /** Minutes on board, when the transport model separates them from access, waits and transfers. */
      onboardMin: number | null;
      transportMode?: TransportMode;
      distanceKm: number | null;
      verification: "live" | "demo" | "pending";
      basis: JourneyBasis | "pending";
      intercity: boolean;
    })
  | (ItemBase & {
      type: "visit";
      stop: TripStop;
      place: TimelinePlace | undefined;
      durationMin: number;
      durationSource: "user" | "guide" | "estimate";
      /** Why the start is fixed, if it is. */
      fixed: "reservation" | "user" | null;
      /** Recorded hours; `open`/`close` are the range used that day, `closed` when shut all day. */
      hours: { label: string; sourceUrl?: string; open?: number; close?: number; closed?: boolean } | null;
      /**
       * `verified`: the planned time fits recorded hours; `provisional`: no usable hours, the time is a guess;
       * `outside`/`closed`: it can't fit that day, so the visit is listed but not given a time.
       */
      hoursStatus: "verified" | "provisional" | "outside" | "closed" | "not-applicable";
      /** Listed without a time because it can't fit the day; it doesn't push later items. */
      unscheduled: boolean;
      /** Seen within another stop's visit that day (its stop id); takes no time of its own. */
      includedIn?: string;
      /** A loose block for wandering a town or neighbourhood, not a fixed attraction. */
      flexible?: { areas: string[] };
      /** Long visit on a departure day with no departure time set: only if the timing allows. */
      conditional?: boolean;
    })
  | (ItemBase & {
      type: "meal";
      meal: MealKind;
      item: DayItem | undefined;
      suggestions: RestaurantPick[];
      /** The visit this meal happens within (long excursions), if any. */
      withinStopId?: string;
      near?: string;
      fixed: boolean;
    })
  | (ItemBase & { type: "custom"; item: DayItem; fixed: boolean })
  | (ItemBase & { type: "evening"; text: string });

export interface TimelineConflict {
  id: string;
  severity: "warning" | "info";
  message: string;
  stopId?: string;
  itemId?: string;
}

export interface DayTip {
  id: string;
  kind: "priority" | "skip" | "sequence" | "booking" | "practical" | "season" | "dining" | "day";
  text: string;
  /** Where the advice comes from: catalogue fields, research briefs, or the schedule itself. */
  basis: "catalogue" | "research" | "schedule";
  sourceUrl?: string;
}

export interface DayTimeline {
  dayIndex: number;
  date: string | null;
  role: "arrival" | "departure" | "single" | "full";
  /** The day changes base by an intercity journey; sightseeing comes after arrival and luggage drop. */
  transfer: { legKey: string; minutes: number | null; arrivesAt: number } | null;
  pace: Pace;
  instructions: ParsedInstructions;
  items: TimelineItem[];
  conflicts: TimelineConflict[];
  tips: DayTip[];
  /** Start of the first and end of the last item, or null for an empty day. */
  span: { start: number; end: number } | null;
  /** Door-to-door travel minutes, each leg counted once. */
  travelMin: number;
  /** True when any leg is still unrouted, so some times use planning buffers. */
  hasPendingTravel: boolean;
}

// ─── Instructions ───────────────────────────────────────────────────────────

export interface ParsedInstructions {
  earliestStart?: number;
  latestEnd?: number;
  relaxed: boolean;
  packed: boolean;
  minimalWalking: boolean;
  vegetarian: boolean;
  vegan: boolean;
  avoidReligious: boolean;
  skipLunch: boolean;
  skipDinner: boolean;
  /** When the traveller arrives on this day, if stated. */
  arrival?: number;
  /** When the traveller leaves (flight, train...) on this day, if stated. */
  departure?: { at: number; by: "flight" | "train" | "other" };
  /** Human-readable list of what the plan is applying. */
  applied: string[];
}

function clockFrom(hourText: string, minuteText: string | undefined, suffix: string | undefined, assumePmBelow = 0): number {
  let hour = Number(hourText);
  const minute = Number(minuteText ?? 0);
  const s = suffix?.toLowerCase();
  if (s === "pm" && hour < 12) hour += 12;
  else if (s === "am" && hour === 12) hour = 0;
  else if (!s && hour < assumePmBelow) hour += 12;
  return Math.min(hour, 23) * 60 + Math.min(minute, 59);
}

const TIME = String.raw`(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?`;
const norm = (s?: string) => s?.replace(/\./g, "");

/** Reads scheduling constraints from free-text traveller instructions (trip, day and stop level). */
export function parseInstructions(texts: (string | undefined | null)[]): ParsedInstructions {
  const text = texts.filter(Boolean).join("\n");
  const result: ParsedInstructions = {
    relaxed: false,
    packed: false,
    minimalWalking: false,
    vegetarian: false,
    vegan: false,
    avoidReligious: false,
    skipLunch: false,
    skipDinner: false,
    applied: [],
  };
  if (!text.trim()) return result;

  const before = new RegExp(String.raw`(?:nothing|no\b[^.\n]*?|don'?t\b[^.\n]*?|avoid\b[^.\n]*?|not\b[^.\n]*?)\bbefore\s+${TIME}`, "i").exec(text);
  const startAt = new RegExp(String.raw`\bstart(?:ing|s)?\s+(?:the\s+day\s+)?(?:at|after|from|no earlier than)\s+${TIME}`, "i").exec(text);
  const lateStart = /\b(late start|sleep in|lie[- ]in|slow mornings?)\b/i.test(text);
  const startMatch = before ?? startAt;
  if (startMatch) result.earliestStart = clockFrom(startMatch[1], startMatch[2], norm(startMatch[3]));
  else if (lateStart) result.earliestStart = 10 * 60;
  if (result.earliestStart !== undefined) result.applied.push(`Starts no earlier than ${formatClock(result.earliestStart)}`);

  const after = new RegExp(String.raw`(?:nothing|no\b[^.\n]*?|don'?t\b[^.\n]*?|avoid\b[^.\n]*?)\bafter\s+${TIME}`, "i").exec(text);
  const backBy = new RegExp(String.raw`\b(?:back|finish(?:ed)?|done|end|wrap up)\w*\s+(?:at\s+the\s+hotel\s+)?(?:by|before)\s+${TIME}`, "i").exec(text);
  const endMatch = backBy ?? after;
  if (endMatch) {
    result.latestEnd = clockFrom(endMatch[1], endMatch[2], norm(endMatch[3]), 8);
    result.applied.push(`Wraps up by ${formatClock(result.latestEnd)}`);
  }

  if (/\b(relax(ed|ing)?|slow(er)?[- ]pace|leisurely|unhurried|not rushed|easy[- ]going|take it easy|lighter)\b/i.test(text)) {
    result.relaxed = true;
    result.applied.push("Relaxed pace");
  } else if (/\b(packed|as much as possible|fit (in )?more|maximi[sz]e|busy days?)\b/i.test(text)) {
    result.packed = true;
    result.applied.push("Fuller days");
  }
  if (/\b(minimi[sz]e|less|little|limit(ed)?|avoid|reduce|no long|not much)\s+(\w+\s+)?walk/i.test(text) || /\b(wheelchair|stroller|pram|mobility)\b/i.test(text)) {
    result.minimalWalking = true;
    result.applied.push("Limited walking");
  }
  if (/\bvegan\b/i.test(text)) {
    result.vegan = true;
    result.vegetarian = true;
    result.applied.push("Vegan meals");
  } else if (/\b(vegetarian|veggie|plant[- ]based)\b/i.test(text)) {
    result.vegetarian = true;
    result.applied.push("Vegetarian meals");
  }
  if (/\b(avoid|skip|no|not interested in|without|exclude|don'?t (?:want|include))\b[^.\n]*\b(religious|church(es)?|mosques?|temples?|cathedrals?|monaster(y|ies)|chapels?)\b/i.test(text)) {
    result.avoidReligious = true;
    result.applied.push("No religious sites");
  }
  if (/\b(skip|no)\s+lunch\b/i.test(text)) {
    result.skipLunch = true;
    result.applied.push("No lunch stop");
  }
  if (/\b(skip|no)\s+dinner\b/i.test(text)) {
    result.skipDinner = true;
    result.applied.push("No dinner plan");
  }
  const arriving = new RegExp(String.raw`\b(?:arriv\w*|land\w*)\b[^.\n]*?\b(?:at|around|@)\s+${TIME}`, "i").exec(text);
  if (arriving) {
    result.arrival = clockFrom(arriving[1], arriving[2], norm(arriving[3]), 7);
    result.applied.push(`Arrives at ${formatClock(result.arrival)}`);
  }
  const leaving = new RegExp(String.raw`\b(flight|fly(?:ing)?|plane|train|depart\w*|leav(?:e|es|ing))\b[^.\n]*?\b(?:at|around|@)\s+${TIME}`, "i").exec(text);
  if (leaving) {
    const word = leaving[1].toLowerCase();
    const by = /^(flight|fly|flying|plane)$/.test(word) ? "flight" : word === "train" ? "train" : "other";
    result.departure = { at: clockFrom(leaving[2], leaving[3], norm(leaving[4]), 7), by };
    result.applied.push(`Leaves at ${formatClock(result.departure.at)}`);
  }
  return result;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

export const toMinutes = (clock: string) => {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
};

export function formatClock(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60) % 24;
  return `${String(h).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** A single daily range like "09:00–18:00" or "9am - 6pm". Anything with weekdays, seasons or several ranges is not parsed. */
export function parseOpeningHours(label: string): { open: number; close: number } | null {
  if (/\b(mon|tue|wed|thu|fri|sat|sun|except|closed|season|summer|winter|varies|until|from\s+\w+\s+to)\b/i.test(label)) return null;
  const ranges = [...label.matchAll(new RegExp(String.raw`${TIME}\s*(?:–|-|to)\s*${TIME}`, "gi"))];
  if (ranges.length !== 1) return null;
  const [, h1, m1, s1, h2, m2, s2] = ranges[0];
  const open = clockFrom(h1, m1, norm(s1));
  const close = clockFrom(h2, m2, norm(s2) ?? (Number(h2) < Number(h1) ? "pm" : undefined));
  return close > open ? { open, close } : null;
}

const PENDING_TRAVEL_BUFFER = 30;
const CHECKOUT_MIN = 20;
const CHECKIN_MIN = 20;
const LUNCH_MIN = 60;
const DINNER_MIN = 90;
const EVENING_START = 18 * 60 + 30;
const EVENING_END = 21 * 60;
const CUSTOM_DEFAULT_MIN = 60;
/** No suggested dinner starts later than this; a later arrival gets a note instead. */
export const LATEST_DINNER = 21 * 60 + 30;
const LUGGAGE_MIN = 20;
/** A base change by a journey at least this long is planned as a transfer day. */
const TRANSFER_JOURNEY_MIN = 75;
/** Visits at least this long on a departure day with no departure time are flagged as conditional. */
const LONG_VISIT_MIN = 150;
/** Time to be at the airport or station before leaving. */
const DEPARTURE_BUFFER = { flight: 180, train: 45, other: 60 } as const;

function sectionFor(start: number, meal?: MealKind): Section {
  if (meal === "lunch") return "lunch";
  if (meal === "dinner") return "evening";
  if (start < 12 * 60) return "morning";
  if (start < 17 * 60 + 30) return "afternoon";
  return "evening";
}

/** Visit length and where it came from. Destinations (towns) get a half-day default from catalogue guidance. */
export function visitLength(stop: TripStop, place: TimelinePlace | undefined): { minutes: number; source: "user" | "guide" | "estimate" } {
  if (stop.durationMin) return { minutes: stop.durationMin, source: "user" };
  if (!place) return { minutes: 120, source: "estimate" };
  const hours = visitHours(place as Place);
  return { minutes: Math.round(hours * 60), source: place.recommendedDuration ? "guide" : "estimate" };
}

/**
 * Wandering a town is a flexible block, not an attraction: shorter when specific sights in the same town
 * already cover part of it.
 */
function flexibleLength(guideMinutes: number, hasSightsInside: boolean): { minutes: number; source: "guide" | "estimate" } {
  return { minutes: Math.min(guideMinutes, hasSightsInside ? 90 : 180), source: "estimate" };
}

function slugId(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

/**
 * Sourced dining areas near the day's places (stops and stays), rotated so days don't repeat. Empty when
 * no researched area applies, so the UI shows a placeholder rather than an invented restaurant.
 */
export function mealSuggestions(countryCodes: string[], dayIndex: number, meal: MealKind, nearSlugs: readonly string[] = []): RestaurantPick[] {
  const areas = diningAreasNear([...new Set(countryCodes)], nearSlugs);
  if (!areas.length) return [];
  const offset = (dayIndex * 2 + (meal === "dinner" ? 1 : 0)) % areas.length;
  const picks = [areas[offset], areas[(offset + 1) % areas.length]].filter((a, i, all) => all.indexOf(a) === i);
  return picks.map((area) => {
    const source = area.sources[0];
    return {
      id: `area-${slugId(area.name)}`,
      kind: "area" as const,
      name: area.name,
      note: area.note,
      provenance: "research" as const,
      ...(source ? { source: { url: source.url, title: source.title, retrievedAt: source.retrievedAt } } : {}),
    };
  });
}

// ─── Timeline ───────────────────────────────────────────────────────────────

export interface TimelineInput {
  trip: Trip;
  dayIndex: number;
  place: (slug: string) => TimelinePlace | undefined;
  legs: readonly TimelineLeg[];
  stays: readonly (NightStay | null)[];
  date?: string | null;
}

export function buildDayTimeline({ trip, dayIndex, place, legs, stays, date = null }: TimelineInput): DayTimeline {
  const day = trip.days[dayIndex];
  const instructions = parseInstructions([trip.instructions, day.instructions]);
  const pace: Pace = instructions.relaxed ? "relaxed" : instructions.packed ? "packed" : "balanced";
  const multiDay = trip.days.length > 1;
  const role: DayTimeline["role"] = !multiDay ? "single" : dayIndex === 0 ? "arrival" : dayIndex === trip.days.length - 1 ? "departure" : "full";
  // Arrival days assume landing, check-in and lunch first; set a start time on the day to change this.
  // Arrival: an hour to reach the hotel and drop bags after landing.
  const arrivalStart = role === "arrival" && instructions.arrival !== undefined ? instructions.arrival + 60 : undefined;
  const dayStart = instructions.earliestStart ?? arrivalStart ?? (role === "arrival" ? 13 * 60 : pace === "relaxed" ? 9 * 60 + 30 : 9 * 60);
  const departure = role === "departure" ? instructions.departure : undefined;
  const leaveBy = departure ? departure.at - DEPARTURE_BUFFER[departure.by] : undefined;
  const windowEnd = Math.min(instructions.latestEnd ?? (pace === "relaxed" ? 18 * 60 : pace === "packed" ? 20 * 60 + 30 : 19 * 60), leaveBy ?? 24 * 60);

  const items: TimelineItem[] = [];
  const conflicts: TimelineConflict[] = [];
  const nameOf = (slug: string) => place(slug)?.name ?? slug;
  const dayLegs = legs.filter((l) => l.leg.dayIndex === dayIndex);
  const legByStop = new Map(dayLegs.filter((l) => l.leg.toStopId).map((l) => [l.leg.toStopId!, l]));
  const eveningLeg = dayLegs.find((l) => l.leg.kind === "to-stay");
  const departureLeg = dayLegs.find((l) => l.leg.kind === "to-departure");
  const arrivalLeg = dayIndex === 0 ? dayLegs.find((l) => l.leg.kind === "from-arrival" && !l.leg.toStopId) : undefined;
  let travelMin = 0;
  let hasPendingTravel = false;

  const userItems = day.items ?? [];
  const mealItem = (meal: MealKind) => userItems.find((i) => i.kind === "meal" && i.meal === meal);
  const customs = userItems.filter((i) => i.kind !== "meal");
  const timedCustoms = customs.filter((i) => i.time).sort((a, b) => toMinutes(a.time!) - toMinutes(b.time!));
  const untimedCustoms = customs.filter((i) => !i.time);
  const placedCustoms = new Set<string>();

  const countryCodes = day.stops.flatMap((s) => place(s.placeSlug)?.countryCode ?? []);
  const lastStay = dayIndex > 0 ? stays[dayIndex - 1] : null;
  const tonight = stays[dayIndex] ?? null;
  const nearSlugs = [
    ...day.stops.flatMap((s) => [s.placeSlug, place(s.placeSlug)?.parentSlug ?? []].flat()),
    ...(tonight ? [tonight.slug] : []),
    ...(lastStay ? [lastStay.slug] : []),
  ];
  const hasPlans = day.stops.length > 0 || customs.length > 0;
  const changingBase = Boolean(tonight && (!lastStay || lastStay.slug !== tonight.slug));
  const legKm = (l: TimelineLeg) => {
    if (l.route) return l.route.distanceKm;
    const [a, b] = [place(l.leg.fromSlug), place(l.leg.toSlug)];
    return a && b ? haversineKm(a.coordinates, b.coordinates) : 0;
  };
  const isIntercity = (l: TimelineLeg) => legKm(l) >= INTERCITY_KM || (l.route?.durationMin ?? 0) >= TRANSFER_JOURNEY_MIN;
  // The journey that moves the traveller to tonight's new base, travelled before the day's sightseeing.
  const morningTransfer =
    changingBase && lastStay ? dayLegs.find((l) => l.leg.kind === "from-stay" && isIntercity(l) && day.stops.some((s) => s.id === l.leg.toStopId)) : undefined;

  let cursor = dayStart;

  const pushTravel = (entry: TimelineLeg) => {
    const minutes = entry.route?.durationMin ?? null;
    if (minutes === null) hasPendingTravel = true;
    const span = minutes ?? PENDING_TRAVEL_BUFFER;
    const journey = entry.route?.journey;
    items.push({
      type: "travel",
      id: `travel-${entry.leg.key}`,
      start: cursor,
      end: cursor + span,
      section: sectionFor(cursor),
      legKey: entry.leg.key,
      kind: entry.leg.kind,
      toStopId: entry.leg.toStopId,
      mode: entry.leg.mode,
      durationMin: minutes,
      onboardMin: journey && journey.segments.length ? journey.onboardMin : null,
      transportMode: journey?.mode,
      distanceKm: entry.route?.distanceKm ?? null,
      verification: entry.route ? entry.route.verification : "pending",
      basis: entry.route ? (entry.route.basis ?? (entry.route.verification === "demo" ? "demo" : "estimated")) : "pending",
      intercity: isIntercity(entry),
    });
    travelMin += minutes ?? 0;
    cursor += span;
  };

  const pushLuggage = () => {
    if (!tonight) return;
    items.push({ type: "luggage", id: `luggage-${day.id}`, start: cursor, end: cursor + LUGGAGE_MIN, section: sectionFor(cursor), staySlug: tonight.slug, stayName: nameOf(tonight.slug) });
    cursor += LUGGAGE_MIN;
  };

  const flushTimedCustoms = (until: number) => {
    for (const item of timedCustoms) {
      if (placedCustoms.has(item.id)) continue;
      const start = toMinutes(item.time!);
      if (start > until) break;
      const duration = item.durationMin ?? CUSTOM_DEFAULT_MIN;
      items.push({ type: "custom", id: item.id, item, start, end: start + duration, section: sectionFor(start), fixed: true });
      placedCustoms.add(item.id);
      cursor = Math.max(cursor, start + duration);
    }
  };

  // Check-out when leaving last night's base.
  if (lastStay && (!tonight || tonight.slug !== lastStay.slug) && (hasPlans || role === "departure")) {
    items.push({
      type: "checkout",
      id: `checkout-${day.id}`,
      start: cursor,
      end: cursor + CHECKOUT_MIN,
      section: sectionFor(cursor),
      staySlug: lastStay.slug,
      stayName: nameOf(lastStay.slug),
    });
    cursor += CHECKOUT_MIN;
  }

  // Lunch
  const lunch = mealItem("lunch");
  const lunchWanted = hasPlans && !lunch?.skipped && !instructions.skipLunch;
  const lunchFixed = lunch?.time ? toMinutes(lunch.time) : null;
  const lunchLength = lunch?.durationMin ?? (pace === "relaxed" ? 75 : LUNCH_MIN);
  let lunchDone = !lunchWanted;
  let lastVisitName: string | undefined;
  const placeLunch = (at: number, withinStopId?: string) => {
    const start = lunchFixed ?? at;
    if (lunchFixed !== null && !withinStopId && cursor > lunchFixed + 10) {
      conflicts.push({ id: `lunch-late-${day.id}`, severity: "warning", itemId: lunch?.id, message: `Lunch is set for ${formatClock(lunchFixed)}, but the previous activity runs until ${formatClock(cursor)}.` });
    }
    items.push({
      type: "meal",
      id: lunch?.id ?? `lunch-${day.id}`,
      meal: "lunch",
      item: lunch,
      suggestions: lunch?.restaurants?.length ? lunch.restaurants : mealSuggestions(countryCodes, dayIndex, "lunch", nearSlugs),
      start,
      end: start + lunchLength,
      section: "lunch",
      withinStopId,
      near: lastVisitName,
      fixed: lunchFixed !== null,
    });
    if (!withinStopId) cursor = Math.max(cursor, start + lunchLength);
    lunchDone = true;
  };

  let eveningVisitEnd: number | null = null;
  // The first day starts with the journey out of the arrival city when that journey is not already tied to a stop.
  if (arrivalLeg) {
    pushTravel(arrivalLeg);
    if (isIntercity(arrivalLeg)) pushLuggage();
  }
  // Evening experiences (shows, sunsets, desert trips) close the day, whatever order they were saved in.
  const isEvening = (s: TripStop) => place(s.placeSlug)?.bestTime === "evening" && !s.reservation?.time && !s.startTime;
  const stopsInOrder = [...day.stops.filter((s) => !isEvening(s)), ...day.stops.filter(isEvening)];
  stopsInOrder.forEach((stop) => {
    const fixedClock = stop.reservation?.time ?? stop.startTime;
    const leg = legByStop.get(stop.id);
    const info = place(stop.placeSlug);
    const parentStop = info?.partOf ? day.stops.find((s) => s !== stop && s.placeSlug === info.partOf) : undefined;
    const flexible = !stop.durationMin && info?.kind === "destination" ? { areas: (info.highlights ?? []).slice(0, 3) } : undefined;
    const length = parentStop
      ? { minutes: 0, source: "guide" as const }
      : flexible
        ? flexibleLength(visitLength(stop, info).minutes, day.stops.some((s) => s !== stop && place(s.placeSlug)?.parentSlug === info!.slug))
        : visitLength(stop, info);
    const span = leg ? (leg.route?.durationMin ?? PENDING_TRAVEL_BUFFER) : 0;

    // Shows, sunsets and desert trips wait for the evening instead of filling the afternoon,
    // but only when nothing but other evening stops comes after them.
    const eveningAt = isEvening(stop) ? Math.min(EVENING_START, EVENING_END - length.minutes) : null;
    if (eveningAt !== null && eveningAt - span > cursor) {
      const leave = eveningAt - span;
      const freeUntil = (until: number, text: string) => {
        if (until - cursor >= 45) items.push({ type: "evening", id: `free-${stop.id}-${cursor}`, start: cursor, end: until, section: sectionFor(cursor), text });
        cursor = Math.max(cursor, until);
      };
      const lunchAt = lunchFixed ?? 12 * 60;
      if (!lunchDone && leave - Math.max(cursor, lunchAt) >= lunchLength) {
        freeUntil(lunchAt, "Free morning — rest, explore near the hotel, or add a stop.");
        placeLunch(cursor);
      }
      freeUntil(leave, `Free time — ${nameOf(stop.placeSlug)} is best later in the day.`);
    }

    if (leg) {
      // Leave just in time for a fixed start; otherwise go straight on.
      if (fixedClock) cursor = Math.max(cursor, toMinutes(fixedClock) - span);
      pushTravel(leg);
      if (leg === morningTransfer) pushLuggage();
    }
    flushTimedCustoms(cursor);

    const fixed: "reservation" | "user" | null = stop.reservation?.time ? "reservation" : stop.startTime ? "user" : null;
    const hoursLabel = info?.openingHours;
    const recorded = hoursOn(hoursLabel, date);
    const parsed = !recorded && hoursLabel ? parseOpeningHours(hoursLabel.label) : null;

    if (!lunchDone && !fixedClock) {
      const target = lunchFixed ?? 12 * 60;
      if (cursor >= target - 15) placeLunch(cursor);
    }

    let start: number;
    if (fixedClock) {
      start = toMinutes(fixedClock);
      if (start < cursor - 5) {
        conflicts.push({
          id: `early-${stop.id}`,
          severity: "warning",
          stopId: stop.id,
          message: `${nameOf(stop.placeSlug)} is set for ${fixedClock}, but you can't arrive before ${formatClock(cursor)}.`,
        });
      }
    } else {
      start = Math.max(cursor, dayStart);
      if (recorded?.status === "open") start = earliestFit(recorded, start, length.minutes)?.start ?? start;
      else if (parsed && start < parsed.open) start = parsed.open;
      for (const block of timedCustoms) {
        if (placedCustoms.has(block.id)) continue;
        const bStart = toMinutes(block.time!);
        const bEnd = bStart + (block.durationMin ?? CUSTOM_DEFAULT_MIN);
        if (bStart < start + length.minutes && bEnd > start) {
          flushTimedCustoms(bStart);
          start = Math.max(start, bEnd);
        }
      }
    }
    const range: [number, number] | null =
      recorded?.status === "open"
        ? (recorded.ranges.find(([open, close]) => start >= open && start < close) ?? null)
        : parsed
          ? [parsed.open, parsed.close]
          : null;
    const name = nameOf(stop.placeSlug);
    const closedToday = recorded?.status === "closed" && Boolean(date);
    const fitsHours = range !== null && start + Math.min(length.minutes, range[1] - range[0]) <= range[1];
    const hoursStatus: Visit["hoursStatus"] =
      parentStop || !info || info.kind === "destination"
        ? "not-applicable"
        : closedToday
          ? "closed"
          : recorded?.status === "open" || parsed
            ? fitsHours
              ? "verified"
              : "outside"
            : "provisional";
    // A visit that can't happen that day is listed without a time instead of pushing the rest of the day.
    const unscheduled = !fixed && (hoursStatus === "closed" || hoursStatus === "outside");
    if (unscheduled || parentStop) start = cursor;
    const end = unscheduled ? start : start + length.minutes;
    const conditional = role === "departure" && !departure && !fixed && !unscheduled && length.minutes >= LONG_VISIT_MIN;

    // Long excursions span lunch: eat on site rather than breaking the visit.
    if (!unscheduled && !lunchDone && start <= 12 * 60 && end >= 14 * 60) {
      lastVisitName = name;
      placeLunch(Math.max(start + 60, 12 * 60 + 30), stop.id);
    }

    items.push({
      type: "visit",
      id: stop.id,
      stop,
      place: info,
      durationMin: unscheduled ? 0 : length.minutes,
      durationSource: length.source,
      fixed,
      hours: hoursLabel
        ? { label: hoursLabel.label, sourceUrl: hoursLabel.sourceUrl, open: range?.[0], close: range?.[1], closed: recorded?.status === "closed" || undefined }
        : null,
      hoursStatus,
      unscheduled,
      ...(parentStop ? { includedIn: parentStop.id } : {}),
      ...(flexible ? { flexible } : {}),
      ...(conditional ? { conditional } : {}),
      start,
      end,
      section: sectionFor(start),
    });

    if (hoursStatus === "closed") {
      conflicts.push({
        id: `hours-${stop.id}`,
        severity: "warning",
        stopId: stop.id,
        message: `${name} is closed on ${weekdayName(date!)}s (${hoursLabel!.label}). ${unscheduled ? "It is listed without a time; move" : "Move"} it to another day.`,
      });
    } else if (hoursStatus === "outside") {
      const which = recorded?.status === "open" && recorded.dated ? "hours that day" : "listed hours";
      conflicts.push({
        id: `hours-${stop.id}`,
        severity: "warning",
        stopId: stop.id,
        message: unscheduled
          ? `${name} doesn't fit within its ${which} (${hoursLabel!.label}) after the earlier plans, so it has no time yet. Move it earlier or to another day.`
          : `${name} is planned ${formatClock(start)}–${formatClock(start + length.minutes)}, outside its ${which} (${hoursLabel!.label}).`,
      });
    }
    if (conditional) {
      conflicts.push({
        id: `conditional-${stop.id}`,
        severity: "info",
        stopId: stop.id,
        message: `${name} takes about ${formatDuration(length.minutes)} on your departure day. Keep it only if your departure time allows; add "flight at HH:MM" to the day's notes to plan around it.`,
      });
    }
    if (leaveBy !== undefined && !unscheduled && end > leaveBy) {
      conflicts.push({
        id: `leave-${stop.id}`,
        severity: "warning",
        stopId: stop.id,
        message: `${name} runs until ${formatClock(end)}, but you need to leave around ${formatClock(leaveBy)} for your ${departure!.by === "other" ? "departure" : departure!.by} at ${formatClock(departure!.at)}.`,
      });
    }
    if (info?.closedUntil && date && date < info.closedUntil) {
      conflicts.push({ id: `closed-${stop.id}`, severity: "warning", stopId: stop.id, message: info.closureNote ?? `${name} is closed until ${info.closedUntil}.` });
    }
    if (info?.religious && instructions.avoidReligious) {
      conflicts.push({ id: `religious-${stop.id}`, severity: "warning", stopId: stop.id, message: `${name} is a religious site, which your instructions ask to avoid.` });
    }
    if (info?.walkingIntensity === "high" && instructions.minimalWalking) {
      conflicts.push({ id: `walking-${stop.id}`, severity: "warning", stopId: stop.id, message: `${name} involves a lot of walking, which your instructions ask to limit.` });
    }
    if (!unscheduled && instructions.earliestStart !== undefined && start < instructions.earliestStart) {
      conflicts.push({ id: `before-${stop.id}`, severity: "warning", stopId: stop.id, message: `${name} starts at ${formatClock(start)}, before your ${formatClock(instructions.earliestStart)} start.` });
    }
    if (unscheduled || parentStop) return;
    lastVisitName = name;
    eveningVisitEnd = eveningAt !== null ? end : null;
    cursor = Math.max(cursor, end);
  });

  flushTimedCustoms(24 * 60);
  for (const item of untimedCustoms) {
    if (!lunchDone && cursor >= (lunchFixed ?? 12 * 60) - 15) placeLunch(cursor);
    const duration = item.durationMin ?? CUSTOM_DEFAULT_MIN;
    items.push({ type: "custom", id: item.id, item, start: cursor, end: cursor + duration, section: sectionFor(cursor), fixed: false });
    cursor += duration;
  }
  if (!lunchDone && cursor <= 15 * 60) placeLunch(Math.max(cursor, 12 * 60));
  const activitiesEnd = cursor;

  // Evening: travel to tonight's base, check-in and dinner.
  const eveningTravel = eveningLeg?.route?.durationMin ?? null;
  const travelFirst = Boolean(eveningLeg && (changingBase || eveningTravel === null || eveningTravel >= 45));
  if (eveningLeg && travelFirst) pushTravel(eveningLeg);
  // Leaving the trip: the journey to the departure point comes after the day's activities, before any dinner.
  if (departureLeg) pushTravel(departureLeg);
  const pushCheckin = () => {
    if (!tonight || !changingBase) return;
    items.push({
      type: "checkin",
      id: `checkin-${day.id}`,
      start: cursor,
      end: cursor + CHECKIN_MIN,
      section: sectionFor(cursor),
      staySlug: tonight.slug,
      stayName: nameOf(tonight.slug),
      // On an arrival day with no arrival time and nothing planned, the position is a default, not a booked time.
      untimed: role === "arrival" && instructions.arrival === undefined && day.stops.length === 0 && !arrivalLeg && !dayLegs.some((l) => l.leg.kind === "from-arrival"),
    });
    cursor += CHECKIN_MIN;
  };
  // Check in before dinner whenever the night is in a new base, even without a travel leg into it.
  pushCheckin();

  const dinner = mealItem("dinner");
  // No default dinner once the traveller has left, or after an evening trip that ends late (desert camps serve dinner).
  const leftToday = role === "departure" && !tonight;
  const lateEvening = eveningVisitEnd !== null && eveningVisitEnd >= EVENING_END;
  const dinnerWanted = hasPlans && !dinner?.skipped && !instructions.skipDinner && (Boolean(dinner) || (!leftToday && !lateEvening));
  if (dinnerWanted) {
    const dinnerFixed = dinner?.time ? toMinutes(dinner.time) : null;
    const target = dinnerFixed ?? (pace === "relaxed" ? 19 * 60 : 19 * 60 + 30);
    if (dinnerFixed === null && target - cursor >= 90) {
      items.push({ type: "evening", id: `evening-${day.id}`, start: cursor, end: target, section: sectionFor(cursor), text: eveningText(day.stops.map((s) => place(s.placeSlug)), tonight ? nameOf(tonight.slug) : undefined, pace) });
    }
    if (dinnerFixed !== null && cursor > dinnerFixed + 10) {
      conflicts.push({ id: `dinner-late-${day.id}`, severity: "warning", itemId: dinner?.id, message: `Dinner is set for ${formatClock(dinnerFixed)}, but the day runs until ${formatClock(cursor)}.` });
    }
    const start = dinnerFixed ?? Math.max(cursor, target);
    const length = dinner?.durationMin ?? DINNER_MIN;
    if (dinnerFixed === null && start > LATEST_DINNER) {
      conflicts.push({
        id: `late-arrival-${day.id}`,
        severity: "info",
        message: `The day's plans end around ${formatClock(cursor)}, too late for a planned dinner. Eat on the way or somewhere near ${tonight ? nameOf(tonight.slug) : "your hotel"}.`,
      });
    } else items.push({
      type: "meal",
      id: dinner?.id ?? `dinner-${day.id}`,
      meal: "dinner",
      item: dinner,
      suggestions: dinner?.restaurants?.length ? dinner.restaurants : mealSuggestions(countryCodes, dayIndex, "dinner", nearSlugs),
      start,
      end: start + length,
      section: "evening",
      near: tonight ? nameOf(tonight.slug) : lastVisitName,
      fixed: dinnerFixed !== null,
    });
    if (dinnerFixed !== null || start <= LATEST_DINNER) cursor = Math.max(cursor, start + length);
  }
  if (eveningLeg && !travelFirst) pushTravel(eveningLeg);

  // Chronological, with each travel row kept directly before the visit it leads to.
  const visitStart = new Map(items.flatMap((i) => (i.type === "visit" ? [[i.stop.id, i.start] as const] : [])));
  const sortKey = (item: TimelineItem) =>
    item.type === "travel" && item.toStopId && visitStart.has(item.toStopId) ? Math.min(item.start, visitStart.get(item.toStopId)! - 0.5) : item.start;
  items.sort((a, b) => sortKey(a) - sortKey(b) || order(a) - order(b));

  // Overlaps between fixed items and the rest. Late arrivals at a fixed visit are already reported.
  const reported = new Set(conflicts.filter((c) => c.id.startsWith("early-")).map((c) => c.stopId));
  const timed = items.filter((i) => !(i.type === "meal" && i.withinStopId) && i.type !== "evening" && i.type !== "travel");
  for (let i = 1; i < timed.length; i++) {
    const prev = timed[i - 1];
    const next = timed[i];
    const involved = [prev, next].some((x) => x.type === "visit" && reported.has(x.stop.id));
    if (!involved && next.start < prev.end - 5 && (isFixed(next) || isFixed(prev))) {
      conflicts.push({
        id: `overlap-${prev.id}-${next.id}`,
        severity: "warning",
        stopId: next.type === "visit" ? next.stop.id : undefined,
        itemId: next.type === "custom" || next.type === "meal" ? next.id : undefined,
        message: `${labelOf(next, nameOf)} (${formatClock(next.start)}) overlaps ${labelOf(prev, nameOf)} (until ${formatClock(prev.end)}).`,
      });
    }
  }

  const visits = items.filter((i): i is Visit => i.type === "visit" && !i.includedIn && !i.unscheduled);
  const transferItem = changingBase
    ? items.find((i): i is Extract<TimelineItem, { type: "travel" }> => i.type === "travel" && i.intercity && (i.kind === "from-stay" || i.kind === "to-stay" || i.kind === "from-arrival"))
    : undefined;
  const transfer = transferItem ? { legKey: transferItem.legKey, minutes: transferItem.durationMin, arrivesAt: transferItem.end } : null;
  if (transferItem && transferItem.kind === "to-stay" && transferItem.end > 22 * 60) {
    conflicts.push({
      id: `late-transfer-${day.id}`,
      severity: "warning",
      message: `The journey to ${tonight ? nameOf(tonight.slug) : "tonight's base"} arrives around ${formatClock(transferItem.end)}. Leave earlier, or move a stop so you arrive before dark and check in comfortably.`,
    });
  }
  if (activitiesEnd > windowEnd + 30 && activitiesEnd !== eveningVisitEnd && visits.length) {
    const drop = lowestPriority(visits);
    conflicts.push({
      id: `overrun-${day.id}`,
      severity: "warning",
      stopId: drop?.stop.id,
      message: `Sightseeing runs until ${formatClock(activitiesEnd)}, past a comfortable ${formatClock(windowEnd)} finish${drop && visits.length > 1 ? `; consider moving ${nameOf(drop.stop.placeSlug)} to another day` : ""}.`,
    });
  }
  if (travelMin >= 300) {
    conflicts.push({ id: `travel-${day.id}`, severity: "warning", message: `${formatDuration(travelMin)} of travel today leaves little time at each stop.` });
  }
  const limit = pace === "relaxed" ? 3 : pace === "packed" ? 6 : 4;
  if (visits.length > limit) {
    conflicts.push({ id: `count-${day.id}`, severity: "info", message: `${visits.length} stops is a lot for a ${pace} day.` });
  }
  const routeOrder = day.stops.flatMap((stop) => visits.filter((v) => v.stop.id === stop.id));
  conflicts.push(...detourConflicts(routeOrder, nameOf));
  if (dayLegs.some((l) => l.route && l.route.verification === "demo")) {
    conflicts.push({ id: `demo-${day.id}`, severity: "info", message: "Some travel times are ATLAS estimates, not timetables. Check schedules before you travel." });
  }

  const span = items.length ? { start: Math.min(...items.map((i) => i.start)), end: Math.max(...items.map((i) => i.end)) } : null;
  return {
    dayIndex,
    date,
    role,
    transfer,
    pace,
    instructions,
    items,
    conflicts,
    tips: dayTips({ visits, items, role, date, instructions, checkout: items.some((i) => i.type === "checkout"), transfer: transferItem, nameOf }),
    span,
    travelMin,
    hasPendingTravel,
  };
}

const ORDER: Record<TimelineItem["type"], number> = { checkout: 0, travel: 1, luggage: 2, visit: 3, custom: 4, meal: 5, evening: 6, checkin: 7 };
const order = (item: TimelineItem) => ORDER[item.type];
const isFixed = (item: TimelineItem) =>
  (item.type === "visit" && item.fixed !== null) || (item.type === "meal" && item.fixed) || (item.type === "custom" && item.fixed);

function labelOf(item: TimelineItem, nameOf: (slug: string) => string): string {
  switch (item.type) {
    case "visit":
      return nameOf(item.stop.placeSlug);
    case "meal":
      return item.meal === "lunch" ? "Lunch" : "Dinner";
    case "custom":
      return item.item.title ?? (item.item.kind === "free" ? "Free time" : "Activity");
    case "travel":
      return "Travel";
    case "checkout":
      return "Check-out";
    case "checkin":
      return "Check-in";
    case "luggage":
      return "Luggage drop";
    default:
      return "Evening";
  }
}

type Visit = Extract<TimelineItem, { type: "visit" }>;

function lowestPriority(visits: Visit[]): Visit | undefined {
  const candidates = visits.filter((v) => !v.fixed && !v.stop.reservation?.confirmed && !v.stop.userAdded);
  return [...(candidates.length ? candidates : [])].sort(
    (a, b) => (b.place?.editorialPriority ?? 2) - (a.place?.editorialPriority ?? 2) || (a.place?.popularity ?? 0) - (b.place?.popularity ?? 0),
  )[0];
}

function topPriority(visits: Visit[]): Visit | undefined {
  return [...visits].sort(
    (a, b) => (a.place?.editorialPriority ?? 2) - (b.place?.editorialPriority ?? 2) || (b.place?.popularity ?? 0) - (a.place?.popularity ?? 0),
  )[0];
}

/** Flags a stop that sits well off the line between its neighbours (straight-line geometry, used only as a hint). */
function detourConflicts(visits: Visit[], nameOf: (slug: string) => string): TimelineConflict[] {
  const out: TimelineConflict[] = [];
  for (let i = 1; i < visits.length - 1; i++) {
    const [a, b, c] = [visits[i - 1].place, visits[i].place, visits[i + 1].place];
    if (!a || !b || !c) continue;
    const direct = haversineKm(a.coordinates, c.coordinates);
    const via = haversineKm(a.coordinates, b.coordinates) + haversineKm(b.coordinates, c.coordinates);
    if (via > direct * 2.2 + 15) {
      out.push({
        id: `detour-${visits[i].stop.id}`,
        severity: "info",
        stopId: visits[i].stop.id,
        message: `${nameOf(b.slug)} is a detour between ${nameOf(a.slug)} and ${nameOf(c.slug)}; it may fit better at the start or end of the day, or on another day.`,
      });
    }
  }
  return out;
}

function eveningText(places: (TimelinePlace | undefined)[], stayName: string | undefined, pace: Pace): string {
  const last = places.filter(Boolean).at(-1);
  const scenic = places.find((p) => p && ["lake", "beach", "viewpoint", "coast"].includes(p.category));
  if (pace === "relaxed") return `Unscheduled time to rest${stayName ? ` in ${stayName}` : ""} before dinner.`;
  if (scenic) return `Free time — ${scenic.name} is the day's best spot for golden hour if you want to linger.`;
  if (last?.kind === "destination") return `Free time to wander ${last.name} at your own pace before dinner.`;
  return `Free time${stayName ? ` in ${stayName}` : ""} before dinner.`;
}

const BOOKING = /\b(book|reserv|in advance|ahead|timed[- ]entry|sell(s)? out|queue|tickets?)\b/i;

function dayTips(input: {
  visits: Visit[];
  items: TimelineItem[];
  role: DayTimeline["role"];
  date: string | null;
  instructions: ParsedInstructions;
  checkout: boolean;
  transfer?: Extract<TimelineItem, { type: "travel" }>;
  nameOf: (slug: string) => string;
}): DayTip[] {
  const { visits, items, role, date, instructions, checkout, transfer, nameOf } = input;
  const tips: DayTip[] = [];
  if (transfer) {
    const arrive = transfer.kind === "from-stay" ? `, arriving around ${formatClock(transfer.end)}` : "";
    tips.push({
      id: "transfer",
      kind: "day",
      basis: "schedule",
      text: `Transfer day: ${transfer.durationMin !== null ? `about ${formatDuration(transfer.durationMin)} door to door` : "the journey time is not routed yet"}${arrive}. Sightseeing is kept near your new base.`,
    });
  }
  if (!visits.length) return tips;

  if (role === "arrival") {
    tips.push({ id: "arrival", kind: "day", basis: "schedule", text: `Arrival day: the plan starts at ${formatClock(items[0].start)}. Set a start time on the first stop to match when you land.` });
  } else if (role === "departure") {
    tips.push({ id: "departure", kind: "day", basis: "schedule", text: "Departure day: keep the last stop close to where you leave from and allow a buffer for onward travel." });
  }
  if (checkout && visits.length) {
    const text =
      role === "departure"
        ? "Check out in the morning and leave luggage with the hotel, then collect it on the way to your departure."
        : transfer?.kind === "from-stay"
          ? "Rooms are rarely ready before mid-afternoon: drop your bags at the new hotel (or station lockers) and check in later."
          : "You change base today: leave luggage at the hotel or in station lockers so you can sightsee unencumbered.";
    tips.push({ id: "luggage", kind: "practical", basis: "schedule", text });
  }

  const top = topPriority(visits);
  if (top && visits.length > 1) {
    const why = top.place?.highlights?.[0];
    tips.push({ id: "priority", kind: "priority", basis: "catalogue", text: `If time runs short, prioritise ${nameOf(top.stop.placeSlug)}${why ? ` — ${why.replace(/\.$/, "")}` : ""}.` });
  }
  if (visits.length >= 3) {
    const drop = lowestPriority(visits);
    if (drop && drop !== top) {
      // Only recorded relationships justify "covered by"; sharing a category or a city does not.
      const relation = top?.place && drop.place ? relationBetween(top.place, drop.place) : null;
      const covered = relation === "same" || (relation === "nested" && drop.place?.partOf === top?.place?.slug);
      tips.push({
        id: "skip",
        kind: "skip",
        basis: "catalogue",
        text: `${nameOf(drop.stop.placeSlug)} is the easiest to drop if the day runs long${covered ? ` — it's covered by your visit to ${nameOf(top!.stop.placeSlug)}` : ""}.`,
      });
    }
  }

  const travel = items.filter((i): i is Extract<TimelineItem, { type: "travel" }> => i.type === "travel" && i.durationMin !== null && i.kind === "stop");
  const longest = [...travel].sort((a, b) => (b.durationMin ?? 0) - (a.durationMin ?? 0))[0];
  if (longest && (longest.durationMin ?? 0) >= 45) {
    const fromIndex = visits.findIndex((v) => v.stop.id === longest.toStopId) - 1;
    const from = visits[fromIndex];
    const to = visits[fromIndex + 1];
    if (from && to) {
      tips.push({
        id: "sequence",
        kind: "sequence",
        basis: "schedule",
        text: `The longest hop is ${nameOf(from.stop.placeSlug)} → ${nameOf(to.stop.placeSlug)} (${formatDuration(longest.durationMin!)}); leave ${nameOf(from.stop.placeSlug)} on time to keep the afternoon intact.`,
      });
    }
  }

  let bookings = 0;
  for (const visit of visits) {
    if (bookings >= 2 || visit.stop.reservation?.confirmed) continue;
    const tip = visit.place?.tips?.find((t) => BOOKING.test(t));
    if (tip) {
      tips.push({ id: `booking-${visit.stop.id}`, kind: "booking", basis: "catalogue", text: `${nameOf(visit.stop.placeSlug)}: ${tip}` });
      bookings++;
    }
  }

  const walker = visits.find((v) => v.place?.walkingIntensity === "high");
  if (walker && !instructions.minimalWalking) {
    tips.push({ id: "walking", kind: "practical", basis: "catalogue", text: `${nameOf(walker.stop.placeSlug)} involves a lot of walking — wear proper shoes and carry water.` });
  }
  const outdoorHigh = visits.find((v) => v.place?.category === "mountain" && v.place.indoorOutdoor !== "indoor");
  if (outdoorHigh) {
    tips.push({ id: "weather", kind: "practical", basis: "catalogue", text: `Check the forecast and summit webcams before heading up to ${nameOf(outdoorHigh.stop.placeSlug)}; clouds can hide the views, and a clear morning is the time to go.` });
  }
  if (date) {
    const month = Number(date.slice(5, 7));
    const offSeason = visits.find((v) => v.place?.bestSeason?.months.length && !v.place.bestSeason.months.includes(month));
    if (offSeason?.place?.bestSeason) {
      tips.push({ id: "season", kind: "season", basis: "catalogue", text: `${nameOf(offSeason.stop.placeSlug)} is outside its best season: ${offSeason.place.bestSeason.note}` });
    }
  }
  if (instructions.vegetarian) {
    tips.push({ id: "diet", kind: "dining", basis: "schedule", text: `You asked for ${instructions.vegan ? "vegan" : "vegetarian"} food: check menus before booking, and use the meal search to find options near each stop.` });
  }
  return tips;
}


/** All days at once. */
export function buildTripTimeline(input: Omit<TimelineInput, "dayIndex" | "date"> & { dateOf: (dayIndex: number) => string | null }) {
  return input.trip.days.map((_, dayIndex) => buildDayTimeline({ ...input, dayIndex, date: input.dateOf(dayIndex) }));
}
