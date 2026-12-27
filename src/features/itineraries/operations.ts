import { uid } from "@/lib/utils";
import type { DayItem, Expense, LegKind, NightStay, Reservation, TravelMode, Trip, TripDay, TripLeg, TripStop } from "./types";

/**
 * Pure, immutable itinerary operations. Every mutation in the planner, the
 * persistence layer and the AI assistant goes through these functions.
 */

const touch = (trip: Trip): Trip => ({ ...trip, updatedAt: new Date().toISOString() });

export function createTrip(input: {
  name: string;
  startDate?: string | null;
  travelers?: number;
  defaultMode?: TravelMode;
  dayCount?: number;
}): Trip {
  const now = new Date().toISOString();
  return {
    id: uid(),
    name: input.name.trim() || "Untitled trip",
    startDate: input.startDate ?? null,
    travelers: input.travelers ?? 2,
    defaultMode: input.defaultMode ?? "transit",
    legModes: {},
    days: Array.from({ length: Math.max(1, input.dayCount ?? 1) }, () => newDay()),
    expenses: [],
    createdAt: now,
    updatedAt: now,
  };
}

export const newDay = (): TripDay => ({ id: uid(), stops: [] });
export const newStop = (placeSlug: string): TripStop => ({ id: uid(), placeSlug });

export function updateTrip(trip: Trip, patch: Partial<Pick<Trip, "name" | "startDate" | "travelers" | "defaultMode" | "notes">>): Trip {
  const next = { ...trip, ...patch };
  // Never more rooms than people.
  if (next.rooms !== undefined && next.rooms > next.travelers) next.rooms = next.travelers;
  return touch(next);
}

/** Rooms booked per night: the traveller's choice, or one room per two travellers. */
export function roomsFor(trip: Pick<Trip, "rooms" | "travelers">): number {
  return trip.rooms ?? Math.ceil(trip.travelers / 2);
}

/** Sets the number of rooms; null goes back to the automatic one-per-two. */
export function setRooms(trip: Trip, rooms: number | null): Trip {
  const next = { ...trip };
  if (rooms === null) delete next.rooms;
  else next.rooms = Math.max(1, Math.min(Math.round(rooms), trip.travelers));
  return touch(next);
}

export function addDay(trip: Trip, afterIndex = trip.days.length - 1): Trip {
  const days = [...trip.days];
  days.splice(afterIndex + 1, 0, newDay());
  return touch({ ...trip, days });
}

/** Removes a day. Its stops move to the previous day (or next, for day 1) unless `dropStops`. */
export function removeDay(trip: Trip, dayId: string, { dropStops = false } = {}): Trip {
  if (trip.days.length <= 1) return trip;
  const index = trip.days.findIndex((d) => d.id === dayId);
  if (index === -1) return trip;
  const removed = trip.days[index];
  const days = trip.days.filter((d) => d.id !== dayId);
  if (!dropStops && removed.stops.length) {
    const target = Math.max(0, index - 1);
    days[target] = { ...days[target], stops: [...days[target].stops, ...removed.stops] };
  }
  return touch({ ...trip, days });
}

/** Moves a whole day (with its stops and note) to `toIndex`; day dates follow the new order. */
export function moveDay(trip: Trip, dayId: string, toIndex: number): Trip {
  const from = trip.days.findIndex((d) => d.id === dayId);
  const to = Math.max(0, Math.min(toIndex, trip.days.length - 1));
  if (from === -1 || from === to) return trip;
  const days = [...trip.days];
  const [day] = days.splice(from, 1);
  days.splice(to, 0, day);
  return touch({ ...trip, days });
}

export function addStop(
  trip: Trip,
  placeSlug: string,
  dayId?: string,
  index?: number,
  { userAdded = false }: { userAdded?: boolean } = {},
): Trip {
  const targetId = dayId ?? trip.days.at(-1)?.id;
  const days = trip.days.map((d) => {
    if (d.id !== targetId) return d;
    const stops = [...d.stops];
    const stop = newStop(placeSlug);
    if (userAdded) stop.userAdded = true;
    stops.splice(index ?? stops.length, 0, stop);
    return { ...d, stops };
  });
  return touch({ ...trip, days });
}

function mapStop(trip: Trip, stopId: string, update: (stop: TripStop) => TripStop): Trip {
  return touch({
    ...trip,
    days: trip.days.map((d) => (d.stops.some((s) => s.id === stopId) ? { ...d, stops: d.stops.map((s) => (s.id === stopId ? update(s) : s)) } : d)),
  });
}

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** Sets or clears (null) the traveller's start time and visit length for a stop. */
export function setStopTiming(trip: Trip, stopId: string, timing: { startTime?: string | null; durationMin?: number | null }): Trip {
  return mapStop(trip, stopId, (stop) =>
    withoutUndefined({
      ...stop,
      startTime: timing.startTime === undefined ? stop.startTime : timing.startTime ?? undefined,
      durationMin: timing.durationMin === undefined ? stop.durationMin : timing.durationMin ?? undefined,
    }),
  );
}

export function setStopCompleted(trip: Trip, stopId: string, completed: boolean): Trip {
  return mapStop(trip, stopId, (stop) => withoutUndefined({ ...stop, completed: completed || undefined }));
}

/** Stores a reservation; its time becomes the visit's fixed start. `null` removes it. */
export function setStopReservation(trip: Trip, stopId: string, reservation: Reservation | null): Trip {
  return mapStop(trip, stopId, (stop) => {
    const next = withoutUndefined({ ...stop, reservation: reservation ?? undefined });
    if (reservation?.time) next.startTime = reservation.time;
    return next;
  });
}

/** Swaps the place of a stop, keeping its position, time and the traveller's notes. */
export function replaceStopPlace(trip: Trip, stopId: string, placeSlug: string): Trip {
  return mapStop(trip, stopId, (stop) =>
    withoutUndefined({
      id: stop.id,
      placeSlug,
      note: stop.note,
      instructions: stop.instructions,
      startTime: stop.startTime,
      userAdded: true,
    }),
  );
}

export function updateTripInstructions(trip: Trip, instructions: string): Trip {
  return touch(withoutUndefined({ ...trip, instructions: instructions.trim() || undefined }));
}

/** Adds or replaces (by id) a meal, free-time or custom item on a day. */
export function upsertDayItem(trip: Trip, dayId: string, item: DayItem): Trip {
  return touch({
    ...trip,
    days: trip.days.map((d) => {
      if (d.id !== dayId) return d;
      const items = d.items ?? [];
      const exists = items.some((i) => i.id === item.id);
      return { ...d, items: exists ? items.map((i) => (i.id === item.id ? withoutUndefined(item) : i)) : [...items, withoutUndefined(item)] };
    }),
  });
}

export function removeDayItem(trip: Trip, dayId: string, itemId: string): Trip {
  return touch({
    ...trip,
    days: trip.days.map((d) => {
      if (d.id !== dayId || !d.items) return d;
      const items = d.items.filter((i) => i.id !== itemId);
      return withoutUndefined({ ...d, items: items.length ? items : undefined });
    }),
  });
}

/** Moves a day item (meal, free time) to another day, dropping its fixed time. */
export function moveDayItem(trip: Trip, itemId: string, fromDayId: string, toDayId: string): Trip {
  const item = trip.days.find((d) => d.id === fromDayId)?.items?.find((i) => i.id === itemId);
  if (!item || fromDayId === toDayId) return trip;
  return upsertDayItem(removeDayItem(trip, fromDayId, itemId), toDayId, { ...item, time: undefined });
}

export function removeStop(trip: Trip, stopId: string): Trip {
  return touch({
    ...trip,
    days: trip.days.map((d) => ({ ...d, stops: d.stops.filter((s) => s.id !== stopId) })),
  });
}

export function findStop(trip: Trip, stopId: string): { dayIndex: number; index: number } | null {
  for (let dayIndex = 0; dayIndex < trip.days.length; dayIndex++) {
    const index = trip.days[dayIndex].stops.findIndex((s) => s.id === stopId);
    if (index !== -1) return { dayIndex, index };
  }
  return null;
}

/** Moves a stop to `toIndex` within `toDayId` (works within and across days). */
export function moveStop(trip: Trip, stopId: string, toDayId: string, toIndex: number): Trip {
  const from = findStop(trip, stopId);
  const toDayIndex = trip.days.findIndex((d) => d.id === toDayId);
  if (!from || toDayIndex === -1) return trip;
  if (from.dayIndex === toDayIndex && from.index === toIndex) return trip;

  const days = trip.days.map((d) => ({ ...d, stops: [...d.stops] }));
  const [stop] = days[from.dayIndex].stops.splice(from.index, 1);
  const bounded = Math.max(0, Math.min(toIndex, days[toDayIndex].stops.length));
  days[toDayIndex].stops.splice(bounded, 0, stop);
  return touch({ ...trip, days });
}

export function updateStopNote(trip: Trip, stopId: string, note: string): Trip {
  return touch({
    ...trip,
    days: trip.days.map((d) => ({
      ...d,
      stops: d.stops.map((s) => (s.id === stopId ? { ...s, note: note || undefined } : s)),
    })),
  });
}

export function updateStopInstructions(trip: Trip, stopId: string, instructions: string): Trip {
  return touch({
    ...trip,
    days: trip.days.map((d) => ({
      ...d,
      stops: d.stops.map((s) => (s.id === stopId ? { ...s, instructions: instructions || undefined } : s)),
    })),
  });
}

export function updateDayNote(trip: Trip, dayId: string, note: string): Trip {
  return touch({ ...trip, days: trip.days.map((d) => (d.id === dayId ? { ...d, note: note || undefined } : d)) });
}

export function updateDayInstructions(trip: Trip, dayId: string, instructions: string): Trip {
  return touch({
    ...trip,
    days: trip.days.map((d) => (d.id === dayId ? { ...d, instructions: instructions || undefined } : d)),
  });
}

export function updateTripPreferences(trip: Trip, preferences: NonNullable<Trip["preferences"]>): Trip {
  return touch({ ...trip, preferences });
}

export function setLegMode(trip: Trip, legKeyValue: string, mode: TravelMode): Trip {
  const legModes = { ...trip.legModes };
  if (mode === trip.defaultMode) delete legModes[legKeyValue];
  else legModes[legKeyValue] = mode;
  return touch({ ...trip, legModes });
}

/**
 * Re-orders stops to match `slugsByDay` while keeping stop ids and notes.
 * Used to apply an AI-suggested order after user confirmation.
 */
export function applyOrder(trip: Trip, slugsByDay: string[][]): Trip {
  const pool = new Map<string, TripStop[]>();
  for (const s of trip.days.flatMap((d) => d.stops)) {
    pool.set(s.placeSlug, [...(pool.get(s.placeSlug) ?? []), s]);
  }
  const days = trip.days.map((d, i) => ({
    ...d,
    stops: (slugsByDay[i] ?? []).map((slug) => pool.get(slug)?.shift() ?? newStop(slug)),
  }));
  return touch({ ...trip, days });
}

export function addExpense(trip: Trip, expense: Omit<Expense, "id">): Trip {
  return touch({ ...trip, expenses: [...trip.expenses, { ...expense, id: uid() }] });
}

export function removeExpense(trip: Trip, expenseId: string): Trip {
  return touch({ ...trip, expenses: trip.expenses.filter((e) => e.id !== expenseId) });
}

export function tripSlugs(trip: Trip): string[] {
  return trip.days.flatMap((d) => d.stops.map((s) => s.placeSlug));
}

/** Every place the trip refers to: stops and chosen stays. */
export function tripPlaceSlugs(trip: Trip): string[] {
  return [...new Set([...tripSlugs(trip), ...trip.days.flatMap((d) => (d.stay ? [d.stay] : [])), ...(trip.arrivalSlug ? [trip.arrivalSlug] : []), ...(trip.departureSlug ? [trip.departureSlug] : [])])];
}

export function containsPlace(trip: Trip, slug: string) {
  return trip.days.some((d) => d.stops.some((s) => s.placeSlug === slug));
}

export const legKey = (fromSlug: string, toSlug: string) => `${fromSlug}>${toSlug}`;

export function dayDate(trip: Trip, dayIndex: number): string | null {
  if (!trip.startDate) return null;
  const d = new Date(`${trip.startDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dayIndex);
  return d.toISOString().slice(0, 10);
}

/**
 * Every journey of the trip, in travel order. With `stays`, each day starts from the night's stay
 * and ends by travelling to the next one; without, stops simply follow each other.
 */
export function deriveLegs(trip: Trip, stays?: (NightStay | null)[]): TripLeg[] {
  const legs: TripLeg[] = [];
  let prev: string | null = null;
  let atStay = false;
  const push = (to: string, dayIndex: number, kind: LegKind, toStopId?: string) => {
    const key = legKey(prev!, to);
    legs.push({
      key,
      kind,
      fromSlug: prev!,
      toSlug: to,
      dayIndex,
      toStopId,
      mode: trip.legModes[key] ?? trip.defaultMode,
      date: dayDate(trip, dayIndex),
    });
  };
  if (trip.arrivalSlug) prev = trip.arrivalSlug;
  trip.days.forEach((day, dayIndex) => {
    day.stops.forEach((stop, i) => {
      if (prev && prev !== stop.placeSlug) {
        const kind: LegKind = dayIndex === 0 && prev === trip.arrivalSlug && i === 0 ? "from-arrival" : i === 0 && atStay ? "from-stay" : "stop";
        push(stop.placeSlug, dayIndex, kind, stop.id);
      }
      prev = stop.placeSlug;
      atStay = false;
    });
    const stay = stays?.[dayIndex];
    if (!stay) return;
    if (prev && prev !== stay.slug) {
      const kind: LegKind = dayIndex === 0 && day.stops.length === 0 && prev === trip.arrivalSlug ? "from-arrival" : "to-stay";
      push(stay.slug, dayIndex, kind);
    }
    prev = stay.slug;
    atStay = true;
  });
  // The last day ends by travelling to where the traveller leaves from.
  const lastDay = trip.days.length - 1;
  if (trip.departureSlug && prev && prev !== trip.departureSlug && lastDay >= 0) {
    push(trip.departureSlug, lastDay, "to-departure");
  }
  return legs;
}

/** Sets where the night after a day is spent; `null` goes back to ATLAS's suggestion. */
export function setStay(trip: Trip, dayId: string, slug: string | null): Trip {
  return touch({ ...trip, days: trip.days.map((d) => (d.id === dayId ? { ...d, stay: slug ?? undefined } : d)) });
}

/** Applies stays for several nights at once, keyed by day index. */
export function applyStays(trip: Trip, slugsByDay: (string | null)[]): Trip {
  return touch({
    ...trip,
    days: trip.days.map((d, i) => (i < slugsByDay.length && slugsByDay[i] !== null ? { ...d, stay: slugsByDay[i]! } : d)),
  });
}

/** Route-request identity: a leg only needs re-routing when this changes. */
export const legRequestId = (leg: Pick<TripLeg, "fromSlug" | "toSlug" | "mode" | "date">) =>
  `${leg.fromSlug}>${leg.toSlug}|${leg.mode}|${leg.date ?? "any"}`;

/** Which route requests appear/disappear between two versions of a trip. */
export function diffLegs(prev: TripLeg[], next: TripLeg[]) {
  const before = new Set(prev.map(legRequestId));
  const after = new Set(next.map(legRequestId));
  return {
    added: next.filter((l) => !before.has(legRequestId(l))),
    removed: prev.filter((l) => !after.has(legRequestId(l))),
    unchanged: next.filter((l) => before.has(legRequestId(l))),
  };
}
