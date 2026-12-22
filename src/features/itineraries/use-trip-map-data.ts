"use client";

import { useMemo } from "react";
import type { MapRoute, MapStay, MapTripStop } from "@/components/map/types";
import type { PlaceSummary } from "@/features/destinations/summary";
import type { LegState } from "@/features/routing/hooks";
import { legVehicle } from "@/features/routing/vehicle";
import type { NightStay, Trip } from "./types";

/** Converts itinerary + routing state into plain map overlay data. */
export function useTripMapData(
  trip: Trip | null | undefined,
  legs: LegState[],
  places: Map<string, PlaceSummary>,
  nightStays: (NightStay | null)[] = [],
) {
  const stops = useMemo<MapTripStop[]>(() => {
    if (!trip) return [];
    let order = 0;
    return trip.days.flatMap((day, dayIndex) =>
      day.stops.flatMap((s) => {
        const p = places.get(s.placeSlug);
        if (!p) return [];
        order++;
        return [
          {
            id: s.id,
            slug: p.slug,
            name: p.name,
            coordinates: p.coordinates,
            order,
            dayIndex,
            category: p.category,
            settlementType: p.settlementType,
          },
        ];
      }),
    );
  }, [trip, places]);

  const routeKey = legs.map((l) => `${l.leg.key}|${l.leg.kind}|${l.route?.requestId ?? "-"}|${l.leg.dayIndex}`).join(",");
  const placeKey = [...places.keys()].join(",");
  const routes = useMemo<MapRoute[]>(
    () =>
      legs.flatMap((l) =>
        l.route
          ? [
              {
                id: l.route.requestId,
                legKey: l.leg.key,
                stayLeg: l.leg.kind !== "stop",
                dayIndex: l.leg.dayIndex,
                mode: l.route.mode,
                vehicle: legVehicle(l.route),
                durationMin: l.route.durationMin,
                verification: l.route.verification,
                geometry: l.route.geometry,
                from: places.get(l.leg.fromSlug)?.coordinates,
                to: places.get(l.leg.toSlug)?.coordinates,
              },
            ]
          : [],
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- legs and places are fresh each render; the keys capture their identity
    [routeKey, placeKey],
  );

  const stayKey = nightStays.map((s) => (s ? `${s.slug}${s.chosen ? "!" : ""}` : "-")).join(",");
  const stays = useMemo<MapStay[]>(() => {
    const bySlug = new Map<string, MapStay>();
    nightStays.forEach((s, i) => {
      const p = s && places.get(s.slug);
      if (!s || !p) return;
      const entry = bySlug.get(p.slug) ?? { slug: p.slug, name: p.name, coordinates: p.coordinates, nights: [], chosen: false };
      entry.nights.push(i + 1);
      entry.chosen ||= s.chosen;
      bySlug.set(p.slug, entry);
    });
    return [...bySlug.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [stayKey, placeKey]);

  const slugs = useMemo(() => new Set(stops.map((s) => s.slug)), [stops]);
  return { stops, routes, stays, slugs };
}
