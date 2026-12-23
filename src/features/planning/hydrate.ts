import "server-only";
import { getRoute } from "@/features/routing/service";
import type { TravelMode } from "@/features/itineraries/types";
import type { Place } from "@/types/domain";
import { planTrip, type PlanResult } from "./engine";
import { estimateTravel, travelKey } from "./travel";
import type { TravelEstimate, TravelLookup, TripRequest } from "./types";

const BUDGET_MS = 7000;
const MAX_LIVE = 28;

function toEstimate(route: Awaited<ReturnType<typeof getRoute>>, mode: TravelMode): TravelEstimate {
  return {
    fromSlug: route.fromSlug,
    toSlug: route.toSlug,
    mode,
    distanceKm: route.distanceKm,
    durationMin: route.durationMin,
    transfers: route.transfers ?? 0,
    verification: route.cached
      ? "cached"
      : route.verification === "live" && route.scheduleBasis === "requested-date"
        ? "timetable"
        : route.verification === "live"
          ? "provider"
          : "estimate",
    provider: route.provider.name,
    notes: route.notes,
    journey: route.journey,
  };
}

async function liveLookup(places: Place[], mode: TravelMode, date: string | null): Promise<TravelLookup> {
  const overrides = new Map<string, TravelEstimate>();
  const started = Date.now();
  let used = 0;

  const pairs: [Place, Place][] = [];
  for (let i = 0; i < places.length; i++) {
    for (let j = i + 1; j < places.length; j++) pairs.push([places[i], places[j]]);
  }

  for (const [from, to] of pairs) {
    if (used >= MAX_LIVE || Date.now() - started > BUDGET_MS) break;
    try {
      const route = await getRoute({
        from: { slug: from.slug, name: from.name, coordinates: from.coordinates, countryCode: from.countryCode, transitStop: from.transitStop },
        to: { slug: to.slug, name: to.name, coordinates: to.coordinates, countryCode: to.countryCode, transitStop: to.transitStop },
        mode,
        date,
      });
      overrides.set(travelKey(from.slug, to.slug, mode), toEstimate(route, mode));
      overrides.set(travelKey(to.slug, from.slug, mode), {
        ...toEstimate(route, mode),
        fromSlug: to.slug,
        toSlug: from.slug,
      });
      used++;
    } catch {
      // Keep the labelled estimate when live routing is unavailable.
    }
  }

  return (from, to, travelMode) => overrides.get(travelKey(from.slug, to.slug, travelMode)) ?? estimateTravel(from, to, travelMode);
}

/** Plans once with estimates, then retries with live legs for the chosen places when time allows. */
export async function planTripWithRoutes(
  request: TripRequest,
  places: Place[],
  countryNames: Record<string, string>,
): Promise<PlanResult> {
  const first = planTrip(request, places, countryNames);
  const slugs = new Set<string>();
  for (const day of first.plan.days) {
    slugs.add(day.base.slug);
    for (const stop of day.stops) slugs.add(stop.slug);
  }
  const nearby = places
    .filter((place) => first.plan.request.countries.includes(place.countryCode) && !place.openData && !slugs.has(place.slug))
    .slice(0, 8);
  const focus = [...places.filter((p) => slugs.has(p.slug)), ...nearby].slice(0, 16);
  if (focus.length < 2) return first;
  const travel = await liveLookup(focus, request.mode, request.startDate);
  const live = planTrip(request, places, countryNames, travel);
  const liveWorse =
    live.quality.score < first.quality.score ||
    live.quality.totalTravelMin > first.quality.totalTravelMin * 1.15 ||
    live.quality.stayChanges > first.quality.stayChanges;
  return liveWorse ? first : live;
}
