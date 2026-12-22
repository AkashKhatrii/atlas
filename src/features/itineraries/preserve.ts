import type { Trip, TripDay, TripStop } from "./types";

/** Fields a traveller owns on a stop. Regeneration never overwrites them. */
function preserveStop(next: TripStop, previous: TripStop | undefined): TripStop {
  if (!previous) return next;
  const kept: TripStop = {
    ...next,
    note: previous.note ?? next.note,
    instructions: previous.instructions ?? next.instructions,
    startTime: previous.startTime ?? next.startTime,
    durationMin: previous.durationMin ?? next.durationMin,
    completed: previous.completed ?? next.completed,
    reservation: previous.reservation ?? next.reservation,
    userAdded: previous.userAdded ?? next.userAdded,
  };
  for (const key of Object.keys(kept) as (keyof TripStop)[]) if (kept[key] === undefined) delete kept[key];
  return kept;
}

function preserveDay(next: TripDay, previous: TripDay | undefined): TripDay {
  if (!previous) return next;
  const previousStops = new Map(previous.stops.map((stop) => [stop.placeSlug, stop]));
  const day: TripDay = {
    ...next,
    note: previous.note ?? next.note,
    instructions: previous.instructions ?? next.instructions,
    stops: next.stops.map((stop) => preserveStop(stop, previousStops.get(stop.placeSlug))),
  };
  const items = previous.items ?? next.items;
  if (items?.length) day.items = items;
  for (const key of Object.keys(day) as (keyof TripDay)[]) if (day[key] === undefined) delete day[key];
  return day;
}

/** A stop the traveller committed to: a confirmed booking, or a place they added themselves. */
export const isPinnedStop = (stop: TripStop) => Boolean(stop.reservation?.confirmed || stop.userAdded);

/**
 * Keeps traveller notes, instructions, times, completion and bookings when a plan is regenerated.
 * Stops the traveller pinned (confirmed reservations, places they added) are put back on their original
 * day if the new plan dropped them.
 */
export function preserveTravellerNotes(previous: Trip, next: Trip): Trip {
  const previousBySlug = new Map<string, TripStop>();
  for (const day of previous.days) {
    for (const stop of day.stops) previousBySlug.set(stop.placeSlug, stop);
  }
  const days = next.days.map((day, index) => {
    const preserved = preserveDay(day, previous.days[index]);
    return {
      ...preserved,
      stops: preserved.stops.map((stop) => preserveStop(stop, previousBySlug.get(stop.placeSlug))),
    };
  });

  const present = new Set(days.flatMap((d) => d.stops.map((s) => s.placeSlug)));
  previous.days.forEach((day, index) => {
    for (const stop of day.stops) {
      if (!isPinnedStop(stop) || present.has(stop.placeSlug) || !days.length) continue;
      const target = Math.min(index, days.length - 1);
      days[target] = { ...days[target], stops: [...days[target].stops, stop] };
      present.add(stop.placeSlug);
    }
  });

  const trip: Trip = {
    ...next,
    id: previous.id,
    createdAt: previous.createdAt,
    expenses: previous.expenses,
    notes: previous.notes ?? next.notes,
    instructions: previous.instructions ?? next.instructions,
    preferences: next.preferences ?? previous.preferences,
    days,
  };
  if (trip.instructions === undefined) delete trip.instructions;
  if (trip.notes === undefined) delete trip.notes;
  return trip;
}
