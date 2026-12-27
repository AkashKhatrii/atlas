import data from "@/data/generated/airports.generated.json";
import { haversineKm } from "@/lib/geo";
import { normalize } from "@/lib/utils";
import type { LngLat } from "@/types/domain";

export interface Airport {
  iata: string;
  name: string;
  municipality?: string;
  countryCode: string;
  size: "large" | "medium" | "small";
  coordinates: LngLat;
}

export interface AirportAccess {
  airport: Airport;
  /** Straight-line km from the place to the airport. */
  km: number;
}

const AIRPORTS = data.airports as Airport[];
/** Beyond this, an airport is not a practical way in or out of a place. */
const MAX_ACCESS_KM = 250;
const TIER = { large: 0, medium: 1, small: 2 } as const;
/**
 * Smaller airports have few routes, so a larger airport is the realistic choice unless it is much
 * farther: more than twice the distance of the nearest one and at least this many km beyond it.
 */
const LARGER_AIRPORT_SLACK_KM = 40;

const cache = new Map<string, AirportAccess | null>();

function municipalityServesTown(municipality: string | undefined, names: string[]): boolean {
  if (!municipality) return false;
  const city = normalize(municipality);
  return names.some((name) => city === name || city.split(/[^a-z0-9]+/).includes(name));
}

function nameServesTown(airportName: string, names: string[]): boolean {
  const name = normalize(airportName);
  return names.some((town) => name === town || name.split(/[^a-z0-9]+/).includes(town));
}

/** A large airport is a metro field for the town when its name or municipality identifies that town. */
function metroAirportServesTown(airport: Airport, names: string[]): boolean {
  return municipalityServesTown(airport.municipality, names) || nameServesTown(airport.name, names);
}

/**
 * The airport with scheduled passenger service a traveller would most likely use for a place
 * (OurAirports data). Prefers airports in the same country; `null` when none is within reach.
 */
export function airportFor(place: { slug: string; countryCode: string; coordinates: LngLat }): AirportAccess | null {
  const hit = cache.get(place.slug);
  if (hit !== undefined) return hit;
  const pick = (pool: Airport[]): AirportAccess | null => {
    const near = pool
      .map((airport) => ({ airport, km: haversineKm(place.coordinates, airport.coordinates) }))
      .filter((a) => a.km <= MAX_ACCESS_KM)
      .sort((a, b) => a.km - b.km);
    if (!near.length) return null;
    const reach = Math.max(near[0].km * 2, near[0].km + LARGER_AIRPORT_SLACK_KM);
    return near.filter((a) => a.km <= reach).sort((a, b) => TIER[a.airport.size] - TIER[b.airport.size] || a.km - b.km)[0];
  };
  const result = pick(AIRPORTS.filter((a) => a.countryCode === place.countryCode)) ?? pick(AIRPORTS);
  cache.set(place.slug, result);
  return result;
}

/**
 * Airports a listed nonstop can use for a town: the usual `airportFor` match, any airport whose
 * municipality is that town, and a large metro airport whose name or municipality identifies that
 * town, such as CDG for Paris, FCO for Rome, and MXP for Milan. Journey routing uses `airportFor`.
 */
export function airportsServingTown(place: {
  slug: string;
  name: string;
  localName?: string;
  countryCode: string;
  coordinates: LngLat;
}): Airport[] {
  const names = [place.name, place.localName].filter((name): name is string => Boolean(name)).map(normalize);
  const pool = AIRPORTS.filter((airport) => airport.countryCode === place.countryCode);
  const serving = pool.filter((airport) => {
    const km = haversineKm(place.coordinates, airport.coordinates);
    if (km > MAX_ACCESS_KM) return false;
    if (municipalityServesTown(airport.municipality, names)) return true;
    return airport.size === "large" && metroAirportServesTown(airport, names);
  });
  const primary = airportFor(place)?.airport;
  if (primary && !serving.some((airport) => airport.iata === primary.iata)) serving.push(primary);
  return serving;
}

export const AIRPORT_SOURCE = { name: data.source, url: data.sourceUrl, retrievedAt: data.retrievedAt };
