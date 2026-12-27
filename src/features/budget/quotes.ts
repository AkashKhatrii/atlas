import { dayDate, roomsFor } from "@/features/itineraries/operations";
import type { BudgetTier, NightStay, Trip } from "@/features/itineraries/types";
import { CURRENCIES, type CurrencyCode, type Place } from "@/types/domain";
import type { TaxStatus } from "./expenses";

export interface HotelNightQuote {
  dayIndex: number;
  nightly: number;
  currency: CurrencyCode;
  tax: TaxStatus;
  reliability: "verified-live";
  retrievedAt: string;
  hotelName?: string;
  sampleSize: number;
  sourceUrl?: string;
}

export interface StayBlock {
  slug: string;
  dayIndexes: number[];
  checkIn: string;
  checkOut: string;
  nights: number;
}

export function isCurrency(value: string): value is CurrencyCode {
  return (CURRENCIES as readonly string[]).includes(value);
}

/** Consecutive nights in the same town, with the dates a hotel search needs. */
export function stayBlocks(trip: Trip, stays: (NightStay | null)[]): StayBlock[] {
  if (!trip.startDate) return [];
  const blocks: StayBlock[] = [];
  for (let i = 0; i < trip.days.length - 1; i++) {
    const slug = stays[i]?.slug;
    const checkIn = dayDate(trip, i);
    const checkOut = dayDate(trip, i + 1);
    if (!slug || !checkIn || !checkOut) continue;
    const last = blocks.at(-1);
    if (last && last.slug === slug && last.dayIndexes.at(-1) === i - 1) {
      last.dayIndexes.push(i);
      last.checkOut = checkOut;
      last.nights += 1;
    } else {
      blocks.push({ slug, dayIndexes: [i], checkIn, checkOut, nights: 1 });
    }
  }
  return blocks;
}

export function adultsPerRoom(trip: Trip): number {
  return Math.min(9, Math.max(1, Math.ceil(trip.travelers / roomsFor(trip))));
}

/** Budget, comfortable and premium pick different points in the same live sample. */
export function pickTierRate(rates: number[], tier: BudgetTier): number | null {
  const sorted = rates.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const index = tier === "budget" ? Math.floor((sorted.length - 1) * 0.25) : tier === "premium" ? Math.ceil((sorted.length - 1) * 0.75) : Math.floor((sorted.length - 1) * 0.5);
  return sorted[index] ?? null;
}

export function quoteStayPlace(slug: string, places: Map<string, Place>): Place | undefined {
  const place = places.get(slug);
  if (!place) return undefined;
  if (place.kind === "destination") return place;
  return place.parentSlug ? places.get(place.parentSlug) : place;
}
