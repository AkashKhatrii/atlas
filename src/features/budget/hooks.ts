"use client";

import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import type { PlaceDetail } from "@/features/destinations/summary";
import { tripPlaceSlugs } from "@/features/itineraries/operations";
import type { NightStay, Trip } from "@/features/itineraries/types";
import type { RouteResult } from "@/features/routing/types";
import { usePreferences } from "@/stores/preferences";
import type { Place } from "@/types/domain";
import { useTripHotelQuotes } from "@/features/hotels/hooks";
import { computeBudget, type BudgetSummary } from "./compute";

async function fetchDetail(slug: string, signal: AbortSignal): Promise<PlaceDetail> {
  const res = await fetch(`/api/destinations/${slug}`, { signal });
  if (!res.ok) throw new Error(`Couldn't load ${slug} (${res.status})`);
  return (await res.json()) as PlaceDetail;
}

/** Full place records (costs, admission) for every place in a trip, plus their overnight parents. */
export function useTripPlaceDetails(trip: Trip | null | undefined) {
  const slugs = useMemo(() => [...new Set(trip ? tripPlaceSlugs(trip) : [])].sort(), [trip]);
  const results = useQueries({
    queries: slugs.map((slug) => ({
      queryKey: ["place", slug],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchDetail(slug, signal),
      staleTime: Infinity,
    })),
  });
  const key = results.map((r) => (r.data ? r.data.place.slug : "-")).join(",");
  const places = useMemo(() => {
    const map = new Map<string, Place>();
    for (const r of results) if (r.data) map.set(r.data.place.slug, r.data.place);
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `results` is a new array each render; `key` captures loaded data
  }, [key]);
  return { places, isLoading: results.some((r) => r.isLoading), isError: results.some((r) => r.isError) };
}

/**
 * Parents of attractions are needed to price nights (overnight base). They are
 * loaded on demand so the budget never silently falls back when data exists.
 */
function useParentPlaces(places: Map<string, Place>) {
  const missing = useMemo(
    () => [...new Set([...places.values()].map((p) => p.parentSlug).filter((s): s is string => Boolean(s && !places.has(s))))].sort(),
    [places],
  );
  const results = useQueries({
    queries: missing.map((slug) => ({
      queryKey: ["place", slug],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchDetail(slug, signal),
      staleTime: Infinity,
    })),
  });
  const key = results.map((r) => (r.data ? r.data.place.slug : "-")).join(",");
  return useMemo(() => {
    const all = new Map(places);
    for (const r of results) if (r.data) all.set(r.data.place.slug, r.data.place);
    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [places, key]);
}

export function useTripBudget(
  trip: Trip | null | undefined,
  routes: Map<string, RouteResult>,
  stays?: (NightStay | null)[],
): {
  budget: BudgetSummary | null;
  isLoading: boolean;
  isError: boolean;
} {
  const { currency, budgetStyle } = usePreferences();
  const { places, isLoading, isError } = useTripPlaceDetails(trip);
  const all = useParentPlaces(places);
  const hotels = useTripHotelQuotes(trip);
  const routeKey = [...routes.keys()].sort().join(",");
  const quoteKey = hotels.quotes.map((quote) => `${quote.dayIndex}:${quote.nightly}:${quote.currency}`).join(",");
  const budget = useMemo(
    () => (trip ? computeBudget({ trip, places: all, routes, currency, style: trip.budget?.tier ?? budgetStyle, stays, hotelQuotes: hotels.quotes }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- routes and quotes are rebuilt every render; the keys capture their contents
    [trip, all, routeKey, quoteKey, currency, budgetStyle, stays],
  );
  return { budget, isLoading: isLoading || hotels.isLoading, isError };
}
