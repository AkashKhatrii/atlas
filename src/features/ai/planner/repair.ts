import type { PlanIssue } from "@/features/planning/assessment";
import { collapseNested, groupRelated, relationBetween, requestedRepeats } from "@/features/planning/experiences";
import { MOVE_DAY_MIN_TRAVEL, visitBudget } from "@/features/planning/days";
import { isMajorExcursion, isWeatherSensitive, visitHours } from "@/features/planning/metadata";
import { dayDate, orderStops, scheduleDay } from "@/features/planning/schedule";
import { maxSharedTravelMin } from "@/features/planning/travel";
import type { InterpretedRequest, TravelLookup } from "@/features/planning/types";
import { TRANSPORT_MODE_LABEL, type TransportMode } from "@/features/transport/types";
import { weekdayName } from "@/lib/opening-hours";
import type { Place } from "@/types/domain";
import type { ProposedDay, ProposedDayStop, ProposedRoute } from "./types";

/**
 * Deterministic repair of an AI-proposed itinerary. The AI chooses places and themes; ATLAS decides
 * where each night is spent (from the route's night counts), removes what can't be planned, folds
 * nested experiences into their parent, keeps transfer and departure days light, and moves stops that
 * break opening hours or the day's capacity to another day at the same base.
 */

export function matchesExclusion(place: Place, exclusions: readonly string[]): boolean {
  const lower = exclusions.map((e) => e.toLowerCase());
  if (lower.includes("religious") && place.religious) return true;
  if (lower.includes("museum") && place.category === "museum") return true;
  if (lower.includes("theme-park") && place.themePark) return true;
  const slug = place.slug.toLowerCase();
  const name = place.name.toLowerCase();
  return lower.some((ex) => ex.length >= 4 && (slug.includes(ex) || name.includes(ex)));
}

/**
 * When the arrival time is unknown, the first night stays in the arrival city.
 * A known arrival time, or a one-day trip, leaves the route unchanged.
 */
export function keepArrivalNight(
  route: ProposedRoute,
  request: { days: number; arrivalHour: number | null; arrivalSlug?: string | null },
): ProposedRoute {
  if (request.days <= 1 || request.arrivalHour !== null || !request.arrivalSlug) return route;
  const bases = route.bases.map((base) => ({ ...base }));
  if (bases[0]?.baseSlug === request.arrivalSlug && bases[0].nights >= 1) return route;
  const donor = bases.reduce((best, base, index) => (base.nights > bases[best].nights ? index : best), 0);
  if (!bases[donor] || bases[donor].nights < 1) return route;
  bases[donor].nights -= 1;
  return {
    ...route,
    bases: [
      { baseSlug: request.arrivalSlug, nights: 1, regionName: request.arrivalSlug, why: "First night in the arrival city." },
      ...bases.filter((base) => base.nights > 0),
    ],
  };
}

/** Where each night is spent, expanded from the route's bases. Null when the route can't be used. */
export function nightsFromRoute(route: ProposedRoute, days: number, bySlug: ReadonlyMap<string, Place>): string[] | null {
  const nights = days - 1;
  const bases = route.bases.filter((b) => bySlug.has(b.baseSlug) && b.nights > 0).map((b) => ({ ...b }));
  if (nights <= 0 || !bases.length) return null;
  let total = bases.reduce((sum, b) => sum + b.nights, 0);
  // Absorb small mismatches in the last base rather than discarding the route.
  const last = bases.at(-1)!;
  if (total !== nights && last.nights + (nights - total) >= 1) {
    last.nights += nights - total;
    total = nights;
  }
  if (total !== nights) return null;
  return bases.flatMap((b) => Array.from({ length: b.nights }, () => b.baseSlug));
}

export interface SkeletonDay {
  dayIndex: number;
  date: string | null;
  weekday: string | null;
  role: "arrival" | "transfer" | "full" | "departure" | "single";
  wakeIn: string | null;
  sleepIn: string | null;
  /** The intercity journey on a transfer, arrival or departure day, from ATLAS's transport model. */
  journey?: { from: string; to: string; mode: TransportMode; modeLabel: string; doorToDoorMin: number; onboardMin: number; basis: string };
}

/** The fixed frame the AI fills in: where each day starts and ends, and the journeys between bases. */
export function planSkeleton(route: ProposedRoute, request: InterpretedRequest, places: readonly Place[], travel: TravelLookup): SkeletonDay[] {
  const bySlug = new Map(places.map((p) => [p.slug, p]));
  const nights = nightsFromRoute(route, request.days, bySlug);
  return Array.from({ length: request.days }, (_, i) => {
    const date = dayDate(request, i);
    const wakeIn = i > 0 ? (nights?.[i - 1] ?? null) : null;
    const sleepIn = i < request.days - 1 ? (nights?.[i] ?? null) : null;
    const role: SkeletonDay["role"] =
      request.days === 1 ? "single" : i === 0 ? "arrival" : i === request.days - 1 ? "departure" : wakeIn && sleepIn && wakeIn !== sleepIn ? "transfer" : "full";
    const day: SkeletonDay = { dayIndex: i, date, weekday: date ? weekdayName(date) : null, role, wakeIn, sleepIn };
    // Arrival and departure days carry their journey too, so the AI plans around it.
    const from = i === 0 ? request.arrival : wakeIn && bySlug.get(wakeIn);
    const to = i === request.days - 1 ? request.departure : sleepIn && bySlug.get(sleepIn);
    if (from && to && from.slug !== to.slug) {
      const estimate = travel(from, to, request.mode);
      const journey = estimate.journey;
      day.journey = {
        from: from.name,
        to: to.name,
        mode: journey?.mode ?? "mixed",
        modeLabel: TRANSPORT_MODE_LABEL[journey?.mode ?? "mixed"],
        doorToDoorMin: estimate.durationMin,
        onboardMin: journey?.onboardMin ?? estimate.durationMin,
        basis: journey?.basis ?? "estimated",
      };
    }
    return day;
  });
}

export interface RepairResult {
  days: ProposedDay[];
  /** Plain-language record of every change ATLAS made to the AI's proposal. */
  changes: string[];
  /** Problems found in the proposal that the repair resolved (kept for transparency, low severity). */
  issues: PlanIssue[];
}

interface Slot {
  place: Place;
  stop: ProposedDayStop;
}

export function repairProposedDays(args: {
  proposedDays: ProposedDay[];
  route: ProposedRoute;
  request: InterpretedRequest;
  instructions: string;
  exclusions: readonly string[];
  places: readonly Place[];
  travel: TravelLookup;
}): RepairResult {
  const { proposedDays, route, request, instructions, exclusions, places, travel } = args;
  const bySlug = new Map(places.map((p) => [p.slug, p]));
  const changes: string[] = [];
  const issues: PlanIssue[] = [];
  const n = request.days;
  const proposedFor = (i: number) => proposedDays.find((d) => d.dayIndex === i) ?? proposedDays[i];
  const label = (i: number) => `Day ${i + 1}`;

  // 1. Nights and bases: from the route when it adds up, otherwise from the proposal.
  const routeNights = nightsFromRoute(route, n, bySlug);
  const fallback = places.find((p) => p.kind === "destination" && request.countries.includes(p.countryCode)) ?? places[0];
  const nights: string[] = [];
  for (let i = 0; i < n - 1; i++) {
    const proposed = proposedFor(i);
    const own = [proposed?.staySlug, proposed?.baseSlug].find((s): s is string => Boolean(s && bySlug.has(s)));
    nights.push(routeNights?.[i] ?? own ?? nights.at(-1) ?? fallback.slug);
    if (routeNights && proposed?.staySlug && proposed.staySlug !== routeNights[i] && bySlug.has(proposed.staySlug)) {
      changes.push(`${label(i)}: night moved to ${bySlug.get(routeNights[i])!.name} to match the route's night counts.`);
    }
  }
  const baseOf = (i: number) => bySlug.get(i < n - 1 ? nights[i] : (nights.at(-1) ?? proposedFor(i)?.baseSlug ?? fallback.slug)) ?? fallback;
  const stayOf = (i: number) => (i < n - 1 ? bySlug.get(nights[i])! : null);
  const startOf = (i: number) => (i > 0 ? bySlug.get(nights[i - 1])! : (request.arrival ?? baseOf(i)));
  const returnOf = (i: number) => stayOf(i) ?? (i === n - 1 ? request.departure : null);
  const inboundOf = (i: number) => (startOf(i).slug !== baseOf(i).slug ? travel(startOf(i), baseOf(i), request.mode).durationMin : 0);
  const isTransfer = (i: number) => inboundOf(i) > maxSharedTravelMin(request.pace);

  // 2. Valid, allowed, not repeated.
  const allowRepeats = requestedRepeats(instructions, places);
  const seen = new Set<string>();
  const slots: Slot[][] = [];
  for (let i = 0; i < n; i++) {
    const day: Slot[] = [];
    for (const stop of proposedFor(i)?.stops ?? []) {
      const place = bySlug.get(stop.slug);
      if (!place) {
        changes.push(`${label(i)}: removed "${stop.slug}", which is not in the ATLAS catalogue.`);
        issues.push({ severity: "low", code: "removed-stop", dayIndex: i, slug: stop.slug, message: `${label(i)}: removed an unknown place proposed by the AI ("${stop.slug}").` });
        continue;
      }
      if (matchesExclusion(place, exclusions)) {
        changes.push(`${label(i)}: removed ${place.name}, which your instructions exclude.`);
        issues.push({ severity: "low", code: "removed-stop", dayIndex: i, slug: place.slug, message: `${label(i)}: removed ${place.name} (excluded by your instructions).` });
        continue;
      }
      if (day.some((s) => s.place.slug === place.slug) || (seen.has(place.slug) && !allowRepeats.has(place.slug) && place.kind !== "destination")) {
        changes.push(`${label(i)}: removed a repeat of ${place.name}.`);
        continue;
      }
      seen.add(place.slug);
      day.push({ place, stop });
    }
    slots.push(day);
  }

  // 3. Nested experiences fold into their parent.
  const allSlugs = new Set(slots.flat().map((s) => s.place.slug));
  slots.forEach((day, i) => {
    const elsewhere = new Set([...allSlugs].filter((slug) => !day.some((s) => s.place.slug === slug)));
    const collapsed = collapseNested(
      day,
      (s) => s.place.slug,
      (slug) => bySlug.get(slug),
      (slug, replacing) => (allSlugs.has(slug) ? null : { place: bySlug.get(slug)!, stop: { ...replacing.stop, slug } }),
      elsewhere,
    );
    for (const [parent, children] of Object.entries(collapsed.included)) {
      for (const child of children) changes.push(`${label(i)}: ${bySlug.get(child)?.name ?? child} is seen as part of ${bySlug.get(parent)?.name ?? parent}, not as a separate stop.`);
    }
    for (const child of collapsed.dropped) {
      const parent = bySlug.get(bySlug.get(child)?.partOf ?? "");
      changes.push(`${label(i)}: removed ${bySlug.get(child)?.name ?? child} as a separate stop; it is seen within the ${parent?.name ?? "parent"} visit.`);
    }
    for (const { to } of collapsed.substituted) allSlugs.add(to);
    slots[i] = collapsed.stops;
  });

  // 4. Days that must stay light, and days that must fit.
  const feasible = (i: number, day: Slot[]) =>
    scheduleDay(order(i, day).map((s) => s.place), baseOf(i), returnOf(i), request, travel, i, inboundOf(i));
  const order = (i: number, day: Slot[]) => {
    const ordered = orderStops(day.map((s) => s.place), baseOf(i), travel, request.mode, dayDate(request, i));
    const grouped = groupRelated(ordered, (p) => p);
    return grouped.map((p) => day.find((s) => s.place.slug === p.slug)!);
  };
  const named = (slot: Slot) => instructions.toLowerCase().includes(slot.place.name.toLowerCase());
  const lightDay = (i: number) => isTransfer(i) || (i === n - 1 && n > 1 && request.departureHour === null);

  // Attractions usually visited together (one site, one ticket) move as a group when they can.
  const partnersOf = (day: Slot[], slot: Slot) => day.filter((s) => s !== slot && ["complex", "combined"].includes(relationBetween(s.place, slot.place) ?? ""));
  const unknownArrival = (j: number) => j === 0 && n > 1 && request.arrivalHour === null;
  // A major excursion owns its day: it never joins another one, or an arrival day without a landing time.
  const takesMajor = (j: number) => !unknownArrival(j) && !slots[j].some((s) => isMajorExcursion(s.place));
  const relocate = (from: number, slot: Slot, reason: string): boolean => {
    const candidates = slots
      .map((_, j) => j)
      .filter((j) => j !== from && baseOf(j).slug === baseOf(from).slug && !lightDay(j) && (!isMajorExcursion(slot.place) || takesMajor(j)))
      .sort((a, b) => slots[a].length - slots[b].length || Math.abs(a - from) - Math.abs(b - from));
    const partners = partnersOf(slots[from], slot);
    for (const group of partners.length ? [[slot, ...partners], [slot]] : [[slot]]) {
      for (const j of candidates) {
        if (!feasible(j, [...slots[j], ...group]).feasible) continue;
        slots[j] = [...slots[j], ...group];
        slots[from] = slots[from].filter((s) => !group.includes(s));
        changes.push(`Moved ${group.map((s) => s.place.name).join(" and ")} from ${label(from)} to ${label(j)}: ${reason}.`);
        return true;
      }
    }
    return false;
  };

  for (let i = 0; i < n; i++) {
    if (isTransfer(i)) {
      for (const slot of slots[i].filter((s) => isMajorExcursion(s.place))) {
        if (!relocate(i, slot, "a long excursion doesn't fit a day that changes base")) {
          slots[i] = slots[i].filter((s) => s !== slot);
          changes.push(`${label(i)}: removed ${slot.place.name}; a long excursion doesn't fit a day that changes base, and no other day at ${baseOf(i).name} has room.`);
        }
      }
    }
    if (i === n - 1 && n > 1 && request.departureHour === null) {
      for (const slot of slots[i].filter((s) => s.place.kind !== "destination" && visitHours(s.place) >= 2.5 && !named(s))) {
        relocate(i, slot, "your departure time is unknown, so the last day stays light");
      }
    }
  }

  for (let i = 0; i < n; i++) {
    const majors = slots[i].filter((s) => isMajorExcursion(s.place));
    const surplus = unknownArrival(i)
      ? majors
      : majors.sort((a, b) => Number(named(b)) - Number(named(a)) || a.place.editorialPriority - b.place.editorialPriority).slice(1);
    const reason = unknownArrival(i) ? "your arrival time is unknown, so the arrival day stays light" : "a major excursion needs a day of its own";
    for (const slot of surplus) {
      if (relocate(i, slot, reason) || named(slot)) continue;
      slots[i] = slots[i].filter((s) => s !== slot);
      changes.push(`${label(i)}: removed ${slot.place.name}; ${reason}, and no other day at ${baseOf(i).name} has room.`);
    }
  }

  for (let i = 0; i < n; i++) {
    const inbound = inboundOf(i);
    const budget = visitBudget(request, i, inbound) ?? Infinity;
    for (let guard = 0; guard < 8; guard++) {
      const schedule = feasible(i, slots[i]);
      if ((schedule.feasible && schedule.visitHours <= budget + 0.5) || !slots[i].length) break;
      const outside = schedule.outsideHours.map((p) => slots[i].find((s) => s.place.slug === p.slug)!).find(Boolean);
      // Never break up a one-ticket pair by removing half of it; validation reports a day it overfills.
      const victim =
        outside ??
        [...slots[i]]
          .filter((s) => !named(s) && !partnersOf(slots[i], s).length)
          .sort((a, b) => (b.place.editorialPriority ?? 2) - (a.place.editorialPriority ?? 2) || (a.place.popularity ?? 0) - (b.place.popularity ?? 0))[0];
      if (!victim) break;
      const reason = outside
        ? `it can't be visited within its opening hours on ${label(i)}`
        : schedule.feasible
          ? `${label(i)} ${inbound >= MOVE_DAY_MIN_TRAVEL ? "changes base" : i === 0 ? "is the arrival day" : "is the departure day"}, which leaves about ${budget} h for sightseeing`
          : `${label(i)} was over capacity`;
      if (!relocate(i, victim, reason)) {
        // Keep places the traveller named, and keep the day non-empty; validation reports what remains.
        if (named(victim) || slots[i].length === 1) break;
        slots[i] = slots[i].filter((s) => s !== victim);
        changes.push(`${label(i)}: removed ${victim.place.name}; ${reason} and no other day at ${baseOf(i).name} has room.`);
      }
    }
  }

  // 5. Weather backups, final ordering and the repaired days.
  const planned = new Set(slots.flat().map((s) => s.place.slug));
  const weatherBound = (s: Slot) => isMajorExcursion(s.place) && isWeatherSensitive(s.place);
  const weatherTip = (i: number, slot: Slot): string | undefined => {
    if (!weatherBound(slot)) return undefined;
    const swap = slots
      .map((_, j) => j)
      .find((j) => j !== i && baseOf(j).slug === baseOf(i).slug && !lightDay(j) && !unknownArrival(j) && !slots[j].some(weatherBound));
    const indoor = places
      .filter((p) => p.kind === "attraction" && p.parentSlug === baseOf(i).slug && !isWeatherSensitive(p) && !planned.has(p.slug) && !matchesExclusion(p, exclusions))
      .sort((a, b) => a.editorialPriority - b.editorialPriority || (b.popularity ?? 0) - (a.popularity ?? 0))[0];
    const parts = [
      swap !== undefined
        ? `Weather-dependent: check the forecast and webcams the evening before; if ${label(swap)} looks clearer, swap the two days.`
        : "Weather-dependent: check the forecast and webcams the evening before; views can be lost in cloud.",
      indoor ? `Bad-weather alternative: ${indoor.name}.` : "",
    ];
    return parts.filter(Boolean).join(" ");
  };
  const withWeather = (i: number, slot: Slot): ProposedDayStop => {
    const tip = weatherTip(i, slot);
    if (!tip || slot.stop.tip?.includes("Weather-dependent")) return slot.stop;
    return { ...slot.stop, tip: [slot.stop.tip, tip].filter(Boolean).join(" ") };
  };

  const days: ProposedDay[] = slots.map((day, i) => {
    const proposed = proposedFor(i);
    const ordered = order(i, day);
    const before = (proposed?.stops ?? []).map((s) => s.slug).join(",");
    const after = ordered.map((s) => s.place.slug).join(",");
    const touched = before.split(",").sort().join(",") !== after.split(",").sort().join(",");
    return {
      dayIndex: i,
      baseSlug: baseOf(i).slug,
      staySlug: stayOf(i)?.slug ?? null,
      // An AI summary that names places no longer on the day would mislead.
      summary: touched || !proposed?.summary ? `${baseOf(i).name}: ${ordered.map((s) => s.place.name).join(", ") || "free day"}.` : proposed.summary,
      diningNote: proposed?.diningNote,
      stops: ordered.map((s) => withWeather(i, s)),
    };
  });
  return { days, changes, issues };
}
