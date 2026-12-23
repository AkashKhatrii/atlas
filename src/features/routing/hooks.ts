"use client";

import { useQueries, type Query } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { deriveLegs, diffLegs, legRequestId } from "@/features/itineraries/operations";
import type { PlaceSummary } from "@/features/destinations/summary";
import { resolveStays } from "@/features/itineraries/stays";
import { TRAVEL_MODES, type Trip, type TripLeg } from "@/features/itineraries/types";
import { summarizeTravel } from "@/features/transport/totals";
import type { RouteResult } from "./types";

async function fetchRoute(leg: TripLeg, signal: AbortSignal): Promise<RouteResult> {
  const res = await fetch("/api/routes", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fromSlug: leg.fromSlug, toSlug: leg.toSlug, mode: leg.mode, date: leg.date }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Routing failed (${res.status})`);
  }
  return ((await res.json()) as { route: RouteResult }).route;
}

/** Routes are only fresh until the provider-specific `expiresAt` (fallbacks expire quickly). */
const routeStaleTime = (query: Query<RouteResult, Error, RouteResult, readonly unknown[]>) => {
  const expires = query.state.data ? Date.parse(query.state.data.expiresAt) : 0;
  return Math.max(0, expires - Date.now());
};

/** Fallbacks from a failed live provider (often a rate limit) are asked for again until a live route arrives. */
const retryDegraded = (query: Query<RouteResult, Error, RouteResult, readonly unknown[]>) => (query.state.data?.degraded ? 50_000 : false);

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Routes one leg in every travel mode for side-by-side comparison (shares the route cache). */
export function useLegComparison(leg: TripLeg | null) {
  const results = useQueries({
    queries: leg
      ? TRAVEL_MODES.map((mode) => {
          const l = { ...leg, mode };
          return {
            queryKey: ["route", legRequestId(l)],
            queryFn: ({ signal }: { signal: AbortSignal }) => fetchRoute(l, signal),
            staleTime: routeStaleTime,
            gcTime: 60 * 60_000,
            refetchInterval: retryDegraded,
            retry: 1,
          };
        })
      : [],
  });
  return TRAVEL_MODES.map((mode, i) => ({
    mode,
    route: results[i]?.data,
    isLoading: results[i]?.isLoading ?? false,
    error: (results[i]?.error as Error | null) ?? null,
  }));
}

export interface LegState {
  leg: TripLeg;
  route: RouteResult | undefined;
  isLoading: boolean;
  error: Error | null;
}

/**
 * Routes every leg of a trip. Legs are keyed by (from, to, mode, date), so
 * reordering only fetches legs that didn't exist before; TanStack Query
 * caches and de-duplicates identical requests across the app.
 */
export function useTripRoutes(trip: Trip | null | undefined, places?: Map<string, PlaceSummary>) {
  // Place data only changes which stays are suggested; key on what that depends on.
  const lookupKey = places ? places.size : 0;
  const stays = useMemo(
    () => (trip ? resolveStays(trip, places?.size ? (slug) => places.get(slug) : undefined) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- places is a fresh Map each render; its size tracks what's loaded
    [trip, lookupKey],
  );
  const legsNow = useMemo(() => (trip ? deriveLegs(trip, stays) : []), [trip, stays]);
  const signature = legsNow.map(legRequestId).join(",");
  // Debounce rapid drag sequences before issuing requests.
  const debouncedSignature = useDebounced(signature, 300);
  const legs = useMemo(
    () => legsNow.filter((l) => debouncedSignature.split(",").includes(legRequestId(l))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recompute only when the debounced signature settles
    [debouncedSignature],
  );

  const prevLegs = useRef<TripLeg[]>([]);
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" && prevLegs.current.length) {
      const { added, removed } = diffLegs(prevLegs.current, legs);
      if (added.length || removed.length) {
        console.debug(`[routing] ${added.length} leg(s) to route, ${removed.length} dropped, ${legs.length - added.length} reused`);
      }
    }
    prevLegs.current = legs;
  }, [legs]);

  const results = useQueries({
    queries: legs.map((leg) => ({
      queryKey: ["route", legRequestId(leg)],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchRoute(leg, signal),
      staleTime: routeStaleTime,
      gcTime: 60 * 60_000,
      refetchInterval: retryDegraded,
      retry: 1,
    })),
  });

  const states: LegState[] = legsNow.map((leg) => {
    const i = legs.findIndex((l) => legRequestId(l) === legRequestId(leg));
    const r = i >= 0 ? results[i] : undefined;
    return { leg, route: r?.data, isLoading: !r || r.isLoading, error: (r?.error as Error | null) ?? null };
  });

  const routeMap = new Map<string, RouteResult>();
  for (const s of states) if (s.route) routeMap.set(legRequestId(s.leg), s.route);

  const summary = summarizeTravel(states.map((s) => s.route));
  return {
    legs: states,
    stays,
    routeMap,
    isRouting: states.some((s) => s.isLoading),
    totals: {
      distanceKm: summary.distanceKm,
      durationMin: summary.totalMin,
      hasDemo: states.some((s) => s.route?.verification === "demo"),
      hasLive: states.some((s) => s.route?.verification === "live"),
      summary,
    },
  };
}
