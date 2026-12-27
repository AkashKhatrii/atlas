import data from "@/data/generated/flight-routes.generated.json";

export interface FlightAirport {
  iata: string;
  city: string;
  countryCode: string;
}

export interface FlightRouteData {
  source: string;
  sourceUrl: string;
  license: string;
  asOf: string;
  airports: FlightAirport[];
  routes: string[];
}

const loaded = data as FlightRouteData;
const routeSet = new Map<FlightRouteData, Set<string>>();

export function loadFlightRoutes(): FlightRouteData {
  return loaded;
}

export function hasNonstop(fromIata: string, toIata: string, routes: FlightRouteData = loaded): boolean {
  let set = routeSet.get(routes);
  if (!set) {
    set = new Set(routes.routes);
    routeSet.set(routes, set);
  }
  return set.has(`${fromIata}>${toIata}`);
}