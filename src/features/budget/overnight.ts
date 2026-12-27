import { resolveStays, suggestedStay } from "@/features/itineraries/stays";
import type { NightStay, Trip } from "@/features/itineraries/types";
import type { Place } from "@/types/domain";

/** Where a day ends: the night's stay, or for the last day the town the trip ends in. */
export function overnightPlace(
  trip: Trip,
  dayIndex: number,
  places: Map<string, Place>,
  stays: (NightStay | null)[] = resolveStays(trip, (s) => places.get(s)),
): Place | undefined {
  const slug = stays[dayIndex]?.slug ?? suggestedStay(trip, dayIndex, (s) => places.get(s));
  return slug ? places.get(slug) : undefined;
}
