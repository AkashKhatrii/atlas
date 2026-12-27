import { airportFor, airportsServingTown } from "@/features/transport/airports";
import { normalize } from "@/lib/utils";
import type { Place } from "@/types/domain";
import { hasNonstop, loadFlightRoutes, type FlightAirport, type FlightRouteData } from "./flight-routes";
import { pickGateway } from "./interpret";
import { gatewayScore, isBaseEligible } from "./metadata";

export interface GatewayChoiceInput {
  originPlace?: string | null;
  arrivalPlace?: string | null;
  departurePlace?: string | null;
  countries: string[];
  places: Place[];
  data?: FlightRouteData;
}

export interface GatewayChoice {
  arrival: Place | null;
  departure: Place | null;
  assumptions: string[];
}

const CREDIT = "Nonstop routes are from WhatFliesWhere (https://whatflieswhere.com/data/routes).";

/** Route-list city names that do not use the common origin name. */
const ORIGIN_CITY_IATA: Record<string, string[]> = {
  goa: ["GOI", "GOX"],
};

function countryName(code: string): string {
  return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
}

function cityAirports(needle: string, data: FlightRouteData): FlightAirport[] {
  const cities = data.airports.filter((a) => {
    const city = normalize(a.city);
    return city === needle || city.split(/[^a-z0-9]+/).includes(needle);
  });
  if (cities.length) return cities;
  const alias = ORIGIN_CITY_IATA[needle];
  return alias ? data.airports.filter((a) => alias.includes(a.iata)) : [];
}

export function matchOrigin(text: string, data: FlightRouteData): FlightAirport[] {
  const needle = normalize(text);
  if (/^[a-z]{2}$/.test(needle)) {
    const country = data.airports.filter((a) => a.countryCode.toLowerCase() === needle);
    if (country.length) return country;
  }
  if (/^[a-z]{3}$/.test(needle)) {
    const alias = ORIGIN_CITY_IATA[needle];
    if (alias) {
      const aliased = data.airports.filter((a) => alias.includes(a.iata));
      if (aliased.length) return aliased;
    }
    const exactCities = data.airports.filter((a) => normalize(a.city) === needle);
    if (exactCities.length) return exactCities;
    const airport = data.airports.find((a) => a.iata.toLowerCase() === needle);
    if (airport) return [airport];
  }
  const cities = cityAirports(needle, data);
  if (cities.length) return cities;
  return data.airports.filter((a) => a.countryCode.toLowerCase() === needle || normalize(countryName(a.countryCode)) === needle);
}

function townAirport(place: Place): string | null {
  return airportFor(place)?.airport.iata ?? null;
}

function townIatas(place: Place): string[] {
  const serving = airportsServingTown(place).map((airport) => airport.iata);
  if (serving.length) return serving;
  const primary = townAirport(place);
  return primary ? [primary] : [];
}

function candidates(places: Place[], countries: string[]): Place[] {
  return places.filter((p) => countries.includes(p.countryCode) && isBaseEligible(p) && townAirport(p));
}

function best(towns: Place[]): Place | null {
  return [...towns].sort((a, b) => gatewayScore(b) - gatewayScore(a) || a.slug.localeCompare(b.slug))[0] ?? null;
}

function linked(town: Place, origins: FlightAirport[], data: FlightRouteData, direction: "in" | "out"): boolean {
  const iatas = townIatas(town);
  if (!iatas.length) return false;
  return origins.some((origin) =>
    iatas.some((iata) => (direction === "in" ? hasNonstop(origin.iata, iata, data) : hasNonstop(iata, origin.iata, data))),
  );
}

function linkedBothWays(town: Place, origin: FlightAirport, data: FlightRouteData): boolean {
  return townIatas(town).some((iata) => hasNonstop(origin.iata, iata, data) && hasNonstop(iata, origin.iata, data));
}

function findTown(token: string | null | undefined, places: Place[], countries: string[]): Place | null {
  if (!token) return null;
  const needle = normalize(token);
  return (
    places.find(
      (p) =>
        countries.includes(p.countryCode) &&
        (normalize(p.slug) === needle ||
          normalize(p.name) === needle ||
          (p.localName ? normalize(p.localName) === needle : false)),
    ) ?? null
  );
}

function originCities(town: Place, origins: FlightAirport[], data: FlightRouteData, direction: "in" | "out"): string[] {
  const iatas = townIatas(town);
  if (!iatas.length) return [];
  return origins
    .filter((origin) =>
      iatas.some((iata) => (direction === "in" ? hasNonstop(origin.iata, iata, data) : hasNonstop(iata, origin.iata, data))),
    )
    .map((origin) => origin.city);
}

function hasListed(town: Place, origins: FlightAirport[], data: FlightRouteData): boolean {
  return linked(town, origins, data, "in") || linked(town, origins, data, "out");
}

function listedNotes(town: Place, origins: FlightAirport[], data: FlightRouteData, originText: string): string[] {
  const notes: string[] = [];
  if (linked(town, origins, data, "in")) {
    const via = originCities(town, origins, data, "in");
    notes.push(`A listed nonstop flight runs from ${via.join(", ") || originText} to ${town.name}`);
  }
  if (linked(town, origins, data, "out")) {
    const via = originCities(town, origins, data, "out");
    notes.push(`A listed nonstop flight runs from ${town.name} to ${via.join(", ") || originText}`);
  }
  return notes;
}

function missingDirection(town: Place, origins: FlightAirport[], data: FlightRouteData, originText: string, needed: "in" | "out"): string {
  if (hasListed(town, origins, data)) {
    return needed === "in"
      ? `No listed nonstop flight runs from ${originText} to ${town.name}`
      : `No listed nonstop flight runs from ${town.name} to ${originText}`;
  }
  return `${town.name} has no listed nonstop`;
}

export function chooseGateways(input: GatewayChoiceInput): GatewayChoice {
  const data = input.data ?? loadFlightRoutes();
  const countries = input.countries.map((c) => c.toUpperCase());
  const typedArrival = findTown(input.arrivalPlace, input.places, countries);
  const typedDeparture = findTown(input.departurePlace, input.places, countries);
  if (typedArrival && typedDeparture) return { arrival: typedArrival, departure: typedDeparture, assumptions: [] };

  const towns = candidates(input.places, countries);
  const originText = input.originPlace?.trim() || "";
  const origins = originText ? matchOrigin(originText, data) : [];
  const canCheck = origins.length > 0;
  const roundTrip = canCheck ? towns.filter((town) => linked(town, origins, data, "in") && linked(town, origins, data, "out")) : [];
  const inbound = canCheck ? towns.filter((town) => linked(town, origins, data, "in")) : [];
  const outbound = canCheck ? towns.filter((town) => linked(town, origins, data, "out")) : [];

  let arrival = typedArrival;
  let departure = typedDeparture;
  if (!arrival && !departure) {
    const both = best(roundTrip);
    if (both) {
      arrival = both;
      departure = both;
    } else if (inbound.length && outbound.length) {
      arrival = best(inbound);
      departure = best(outbound);
    } else if (inbound.length) {
      arrival = best(inbound);
    } else if (outbound.length) {
      departure = best(outbound);
    }
  } else if (!departure && typedArrival) {
    departure = linked(typedArrival, origins, data, "out") ? typedArrival : best(outbound) ?? best(roundTrip);
  } else if (!arrival && typedDeparture) {
    arrival = linked(typedDeparture, origins, data, "in") ? typedDeparture : best(inbound) ?? best(roundTrip);
  }

  if (!arrival) arrival = pickGateway(input.places, countries[0]);
  if (!departure) departure = pickGateway(input.places, countries.at(-1)!);

  return {
    arrival,
    departure,
    assumptions: gatewayAssumptions({
      originPlace: input.originPlace,
      arrival,
      departure,
      typedArrival,
      typedDeparture,
      countries,
      places: input.places,
      data,
    }),
  };
}

/** Assumptions for the arrival and departure towns that were actually kept or chosen. */
export function gatewayAssumptions(input: {
  originPlace?: string | null;
  arrival: Place | null;
  departure: Place | null;
  typedArrival: Place | null;
  typedDeparture: Place | null;
  countries: string[];
  places: Place[];
  data?: FlightRouteData;
}): string[] {
  const data = input.data ?? loadFlightRoutes();
  const countries = input.countries.map((c) => c.toUpperCase());
  const { arrival, departure, typedArrival, typedDeparture } = input;
  if (typedArrival && typedDeparture) return [];

  const towns = candidates(input.places, countries);
  const originText = input.originPlace?.trim() || "";
  const origins = originText ? matchOrigin(originText, data) : [];
  const unmatched = Boolean(originText) && origins.length === 0;
  const canCheck = origins.length > 0;
  const roundTrip = canCheck ? towns.filter((town) => linked(town, origins, data, "in") && linked(town, origins, data, "out")) : [];
  const inbound = canCheck ? towns.filter((town) => linked(town, origins, data, "in")) : [];
  const outbound = canCheck ? towns.filter((town) => linked(town, origins, data, "out")) : [];

  const assumptions: string[] = [];
  if (!originText) {
    assumptions.push(`Travelling from was not given, so direct flights were not checked. The plan arrives in ${arrival?.name} and leaves from ${departure?.name}.`);
  } else if (unmatched) {
    assumptions.push(`Travelling from "${originText}" could not be placed, so direct flights were not checked. The plan arrives in ${arrival?.name} and leaves from ${departure?.name}.`);
  } else if (arrival && departure) {
    const arrivalIn = linked(arrival, origins, data, "in");
    const departureOut = linked(departure, origins, data, "out");
    const sameCity = arrival.slug === departure.slug;
    const kept =
      typedArrival && !typedDeparture
        ? `The typed arrival city ${typedArrival.name} was kept. `
        : !typedArrival && typedDeparture
          ? `The typed departure city ${typedDeparture.name} was kept. `
          : "";
    const credit = `Route list date: ${data.asOf}. ${CREDIT}`;
    const chosenListed = (): string[] => {
      const notes = listedNotes(arrival, origins, data, originText);
      if (!sameCity) notes.push(...listedNotes(departure, origins, data, originText));
      return notes;
    };
    const otherListed = (): string[] => {
      const notes: string[] = [];
      for (const town of inbound) {
        if (linked(town, origins, data, "in")) {
          const via = originCities(town, origins, data, "in");
          notes.push(`A listed nonstop flight runs from ${via.join(", ") || originText} to ${town.name}`);
        }
      }
      for (const town of outbound) {
        if (linked(town, origins, data, "out")) {
          const via = originCities(town, origins, data, "out");
          notes.push(`A listed nonstop flight runs from ${town.name} to ${via.join(", ") || originText}`);
        }
      }
      return [...new Set(notes)];
    };

    if (sameCity && arrivalIn && departureOut) {
      const via = origins.filter((origin) => linkedBothWays(arrival, origin, data)).map((origin) => origin.city);
      assumptions.push(
        `${kept}A listed nonstop flight runs between ${via.join(", ") || originText} and ${arrival.name} in both directions, so the plan arrives in ${arrival.name} and leaves from ${arrival.name}. ${credit}`,
      );
    } else if (arrivalIn && departureOut) {
      if (roundTrip.length === 0 && !kept) {
        assumptions.push(
          `No single city had a listed nonstop both ways. The plan arrives in ${arrival.name} and leaves from ${departure.name}. ${credit}`,
        );
      } else {
        const listed = chosenListed();
        assumptions.push(
          `${kept}${listed.join(". ")}. The plan arrives in ${arrival.name} and leaves from ${departure.name}. ${credit}`,
        );
      }
    } else if (arrivalIn || departureOut) {
      const listed = chosenListed();
      const otherEndMissing = (!arrivalIn && inbound.length === 0) || (!departureOut && outbound.length === 0);
      let missing = "";
      if (sameCity || otherEndMissing) {
        const town = !arrivalIn ? arrival : departure;
        const needed = !arrivalIn ? "in" : "out";
        missing = ` ${missingDirection(town, origins, data, originText, needed)}, so a connection may be needed.`;
      }
      assumptions.push(
        `${kept}${listed.join(". ")}.${missing} The plan arrives in ${arrival.name} and leaves from ${departure.name}. ${credit}`,
      );
    } else if (inbound.length || outbound.length) {
      const listed = chosenListed();
      if (!listed.length) listed.push(...otherListed());
      const missing = sameCity
        ? missingDirection(arrival, origins, data, originText, arrivalIn ? "out" : "in")
        : `${missingDirection(arrival, origins, data, originText, "in")}. ${missingDirection(departure, origins, data, originText, "out")}`;
      assumptions.push(
        `${kept}${listed.join(". ")}. ${missing}, so a connection may be needed. The plan arrives in ${arrival.name} and leaves from ${departure.name}. ${credit}`,
      );
    } else {
      assumptions.push(
        `No listed nonstop flight was found from ${originText}, so the plan uses ${arrival.name} for arrival and ${departure.name} for departure and a connection may be needed. ${credit}`,
      );
    }
  } else {
    assumptions.push(
      `No listed nonstop flight was found from ${originText}, so the plan uses ${arrival?.name} for arrival and ${departure?.name} for departure and a connection may be needed. Route list date: ${data.asOf}. ${CREDIT}`,
    );
  }
  return assumptions;
}