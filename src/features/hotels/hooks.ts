"use client";

import { useQuery } from "@tanstack/react-query";
import type { HotelNightQuote } from "@/features/budget/quotes";
import type { Trip } from "@/features/itineraries/types";

async function fetchHotelQuotes(trip: Trip, signal: AbortSignal) {
  const res = await fetch("/api/hotels/quote", {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trip }),
  });
  if (!res.ok) throw new Error(`Hotel quote failed (${res.status})`);
  return (await res.json()) as { quotes: HotelNightQuote[]; provider: "amadeus" | "none"; note: string };
}

export function useTripHotelQuotes(trip: Trip | null | undefined) {
  const key = trip
    ? [trip.id, trip.startDate, trip.travelers, trip.rooms, trip.budget?.tier, trip.budget?.hotelTier, trip.days.map((day) => `${day.stay ?? ""}:${day.stops.map((stop) => stop.placeSlug).join(",")}`).join("|")].join(";")
    : "";
  const query = useQuery({
    queryKey: ["hotel-quotes", key],
    enabled: Boolean(trip?.startDate && trip.days.some((day) => day.stops.length)),
    queryFn: ({ signal }) => fetchHotelQuotes(trip!, signal),
    staleTime: 10 * 60_000,
  });
  return { quotes: query.data?.quotes ?? [], note: query.data?.note, isLoading: query.isFetching };
}
