import "server-only";
import { resolvePlace } from "@/features/destinations/open-data";
import { getRoute, toRoutePoint } from "@/features/routing/service";
import type { RouteResult } from "@/features/routing/types";
import type { Place } from "@/types/domain";
import { deriveLegs, legRequestId, tripPlaceSlugs } from "./operations";
import { resolveStays } from "./stays";
import type { Trip, TripLeg } from "./types";

/** Every place a trip refers to, plus the towns its attractions belong to (needed to suggest stays). */
export async function loadTripPlaces(trip: Trip): Promise<Map<string, Place>> {
  const load = async (slugs: string[]) =>
    (await Promise.all(slugs.map((s) => resolvePlace(s).catch(() => undefined)))).filter((p): p is Place => p !== undefined);
  const places = new Map((await load(tripPlaceSlugs(trip))).map((p) => [p.slug, p]));
  const parents = [...new Set([...places.values()].flatMap((p) => (p.parentSlug && !places.has(p.parentSlug) ? [p.parentSlug] : [])))];
  for (const p of await load(parents)) places.set(p.slug, p);
  return places;
}

/** Routes legs through the shared routing cache, keyed by `legRequestId`. Unroutable legs are left out. */
export async function routeLegs(legs: TripLeg[]): Promise<Map<string, RouteResult>> {
  const routes = new Map<string, RouteResult>();
  await Promise.all(
    legs.map(async (leg) => {
      const [from, to] = await Promise.all([toRoutePoint(leg.fromSlug), toRoutePoint(leg.toSlug)]);
      if (!from || !to) return;
      const r = await getRoute({ from, to, mode: leg.mode, date: leg.date }).catch(() => null);
      if (r) routes.set(legRequestId(leg), r);
    }),
  );
  return routes;
}

/** A trip's places, stays, legs and routes, as the planner shows them. */
export async function planTrip(trip: Trip) {
  const places = await loadTripPlaces(trip);
  const stays = resolveStays(trip, (s) => places.get(s));
  const legs = deriveLegs(trip, stays);
  const routes = await routeLegs(legs);
  return { places, stays, legs, routes };
}
