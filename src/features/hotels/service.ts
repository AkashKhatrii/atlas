import "server-only";
import { quoteStayPlace, stayBlocks, adultsPerRoom, type HotelNightQuote } from "@/features/budget/quotes";
import { tierOf } from "@/features/budget/expenses";
import { loadTripPlaces } from "@/features/itineraries/server";
import { resolveStays } from "@/features/itineraries/stays";
import type { Trip } from "@/features/itineraries/types";
import { amadeusConfigured, quoteAmadeusStay } from "@/lib/providers/hotels/amadeus";

export interface HotelQuoteResult {
  quotes: HotelNightQuote[];
  provider: "amadeus" | "none";
  note: string;
}

export async function quoteTripHotels(trip: Trip): Promise<HotelQuoteResult> {
  if (!trip.startDate) return { quotes: [], provider: "none", note: "Set trip dates to look up hotel prices for the stay." };
  if (!amadeusConfigured()) {
    return { quotes: [], provider: "none", note: "Live hotel prices need Amadeus Enterprise credentials. City reference rates are used until then." };
  }
  const places = await loadTripPlaces(trip);
  const stays = resolveStays(trip, (slug) => places.get(slug));
  const tier = trip.budget?.hotelTier ?? trip.budget?.tier ?? tierOf(undefined);
  const adults = adultsPerRoom(trip);
  const quotes: HotelNightQuote[] = [];
  const signal = AbortSignal.timeout(20_000);
  for (const block of stayBlocks(trip, stays)) {
    const place = quoteStayPlace(block.slug, places);
    if (!place) continue;
    try {
      const quote = await quoteAmadeusStay({
        lat: place.coordinates.lat,
        lng: place.coordinates.lng,
        checkIn: block.checkIn,
        checkOut: block.checkOut,
        nights: block.nights,
        adults,
        tier,
        signal,
      });
      if (!quote) continue;
      for (const dayIndex of block.dayIndexes) quotes.push({ ...quote, dayIndex });
    } catch (error) {
      console.warn("[hotels] quote failed", block.slug, error);
    }
  }
  return {
    quotes,
    provider: "amadeus",
    note: quotes.length ? "Hotel nights use a live Amadeus sample for these dates." : "Amadeus returned no hotel price for these dates. City reference rates are used.",
  };
}
