import type { NightStay, Trip } from "./types";

/** Moving to a different stay costs packing, check-out and hauling luggage; counted as travel time. */
export const CHECKOUT_MINUTES = 45;

/** What stay logic needs to know about a place. */
export type StayLookup = (slug: string) => { kind: "destination" | "attraction"; parentSlug?: string } | undefined;

/**
 * ATLAS's default guess for the night after `dayIndex`: the last town visited so far,
 * or the town an attraction belongs to.
 */
export function suggestedStay(trip: Trip, dayIndex: number, lookup: StayLookup): string | undefined {
  for (let d = dayIndex; d >= 0; d--) {
    const stops = trip.days[d].stops;
    for (let i = stops.length - 1; i >= 0; i--) {
      const p = lookup(stops[i].placeSlug);
      if (!p) continue;
      if (p.kind === "destination") return stops[i].placeSlug;
      if (p.parentSlug && lookup(p.parentSlug)) return p.parentSlug;
    }
  }
  return undefined;
}

/**
 * The stay for every night of the trip, indexed by the day it follows. The last day has no night.
 * Chosen stays win; otherwise ATLAS's suggestion is used (only when `lookup` is available).
 */
export function resolveStays(trip: Trip, lookup?: StayLookup): (NightStay | null)[] {
  return trip.days.map((day, i) => {
    if (i === trip.days.length - 1) return null;
    if (day.stay) return { slug: day.stay, chosen: true };
    const slug = lookup ? suggestedStay(trip, i, lookup) : undefined;
    return slug ? { slug, chosen: false } : null;
  });
}

/** Number of times the travellers move to a different stay. */
export function stayChanges(stays: (NightStay | null)[]): number {
  const slugs = stays.filter((s): s is NightStay => s !== null).map((s) => s.slug);
  return slugs.reduce((n, s, i) => n + (i > 0 && s !== slugs[i - 1] ? 1 : 0), 0);
}
