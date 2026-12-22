import { addStop, createTrip } from "@/features/itineraries/operations";
import type { Trip } from "@/features/itineraries/types";

/** Builds a dated trip with the given slugs per day. */
export function tripWith(days: string[][], overrides: Partial<Trip> = {}): Trip {
  let trip: Trip = { ...createTrip({ name: "Test", startDate: "2027-06-14", dayCount: days.length }), ...overrides };
  days.forEach((slugs, i) => {
    for (const slug of slugs) trip = addStop(trip, slug, trip.days[i].id);
  });
  return trip;
}

export const slugsByDay = (trip: Trip) => trip.days.map((d) => d.stops.map((s) => s.placeSlug));
