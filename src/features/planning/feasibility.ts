import type { Place } from "@/types/domain";
import { isAlpine, visitHours } from "./metadata";
import type { InterpretedRequest, TravelLookup } from "./types";

export const MEAL_HOURS = 0.75;

export function roundTripMin(base: Place, place: Place, travel: TravelLookup, mode: InterpretedRequest["mode"]): number {
  return travel(base, place, mode).durationMin + travel(place, base, mode).durationMin;
}

/** A day trip fits when the visit, both transfers, and a meal still leave the day usable. */
export function dayTripFits(
  base: Place,
  place: Place,
  travel: TravelLookup,
  request: InterpretedRequest,
  dayHours: number,
): boolean {
  if (place.slug === base.slug) return true;
  const travelHours = roundTripMin(base, place, travel, request.mode) / 60;
  const meal = dayHours >= 6 ? MEAL_HOURS : 0;
  return travelHours + visitHours(place) + meal <= dayHours + 0.35;
}

export function transferFitsDay(durationMin: number, budgetMin: number): boolean {
  return durationMin <= budgetMin;
}

export function walkingAllowed(place: Place, request: InterpretedRequest): boolean {
  if (request.walkingTolerance !== "low") return true;
  if (place.walkingIntensity) return place.walkingIntensity !== "high";
  return !isAlpine(place) && place.category !== "nature";
}
