import { airportFor, type Airport } from "@/features/transport/airports";
import { haversineKm } from "@/lib/geo";
import type { Place } from "@/types/domain";

export interface Gateway {
  /** The catalogue town a traveller passes through to reach the airport; may be the base itself. */
  place: Place;
  airport: Airport;
}

/**
 * Where a traveller would fly in or out for a base: the airport they would use (larger airports
 * preferred, see `airportFor`) and the catalogue town nearest to it in the same country, so the trip
 * carries the transfer between base and airport. `null` when no airport with scheduled flights is within reach.
 */
export function gatewayFor(base: Place, places: readonly Place[]): Gateway | null {
  const access = airportFor(base);
  if (!access) return null;
  const { airport } = access;
  let place = base;
  let best = access.km;
  for (const p of places) {
    if (p.kind !== "destination" || p.countryCode !== base.countryCode || p.overnightSuitable === false) continue;
    const km = haversineKm(p.coordinates, airport.coordinates);
    if (km < best) {
      best = km;
      place = p;
    }
  }
  return { place, airport };
}
