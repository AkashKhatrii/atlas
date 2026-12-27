import type { Place } from "@/types/domain";
import { gatewayScore, isBaseEligible } from "./metadata";
import { chooseGateways, gatewayAssumptions } from "./origin-gateways";
import type { InterpretedRequest, TripRequest } from "./types";

function monthOf(startDate: string | null): number | null {
  if (!startDate) return null;
  const month = Number(startDate.slice(5, 7));
  return month >= 1 && month <= 12 ? month : null;
}

function hourOf(time: string | null | undefined): number | null {
  if (!time) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const hour = Number(match[1]) + Number(match[2]) / 60;
  return hour >= 0 && hour < 24 ? hour : null;
}

function findPlace(token: string | null | undefined, places: Place[], countries: string[]): Place | null {
  if (!token) return null;
  const needle = token.trim().toLowerCase();
  return (
    places.find((p) => countries.includes(p.countryCode) && (p.slug === needle || p.name.toLowerCase() === needle || p.localName?.toLowerCase() === needle)) ??
    null
  );
}

export function pickGateway(places: Place[], country: string): Place | null {
  return (
    places
      .filter((p) => p.countryCode === country && isBaseEligible(p))
      .sort((a, b) => gatewayScore(b) - gatewayScore(a) || a.slug.localeCompare(b.slug))[0] ?? null
  );
}

export function interpretRequest(input: TripRequest, places: Place[]): InterpretedRequest {
  const countries = input.countries.map((c) => c.toUpperCase());
  const days = Math.max(1, Math.min(21, Math.round(input.days)));
  const pool = places.filter((p) => countries.includes(p.countryCode) && !p.openData);
  const chosen = chooseGateways({
    originPlace: input.originPlace,
    arrivalPlace: input.arrivalPlace,
    departurePlace: input.departurePlace,
    countries,
    places: pool,
  });
  const arrival = findPlace(input.arrivalPlace, pool, countries) ?? chosen.arrival;
  const departure = findPlace(input.departurePlace, pool, countries) ?? chosen.departure;
  const assumptions = tripAssumptions(input, arrival, days, chosen.assumptions);

  return {
    ...input,
    countries,
    days,
    month: monthOf(input.startDate),
    arrival,
    departure,
    arrivalHour: hourOf(input.arrivalTime),
    departureHour: hourOf(input.departureTime),
    stayStyle: input.stayStyle ?? "few-bases",
    walkingTolerance: input.walkingTolerance ?? "moderate",
    visitAllCountries: input.visitAllCountries ?? true,
    exclusions: input.exclusions ?? [],
    preferences: input.preferences ?? [],
    assumptions,
  };
}

function tripAssumptions(input: TripRequest, arrival: Place | null, days: number, gateway: string[]): string[] {
  const assumptions: string[] = [...gateway];
  if (!input.arrivalTime) assumptions.push("Arrival time was not given, so the first night stays in the arrival city and the first day is kept lighter.");
  else assumptions.push(`Arrival time ${input.arrivalTime} is used to keep the first day realistic.`);
  if (!input.departureTime) assumptions.push("Departure time was not given, so the last day is not packed.");
  else assumptions.push(`Departure time ${input.departureTime} is used to keep the last day practical.`);
  if (!input.startDate) assumptions.push("No start date was given, so season is treated as a preference rather than a dated constraint.");
  if (input.exclusions?.includes("religious")) assumptions.push("Religious attractions are excluded because you asked to leave them out.");
  if (input.exclusions?.includes("museum")) assumptions.push("Museums are excluded because you asked to leave them out.");
  if (input.exclusions?.includes("theme-park")) assumptions.push("Theme parks are excluded because you asked to leave them out.");
  if (input.firstVisit) assumptions.push("This is treated as a first visit, so well-known first-time experiences are considered before specialist stops.");
  if (arrival && (arrival.recommendedDuration?.maxHours ?? 0) >= days * 12 && days <= 6) {
    assumptions.push(`${arrival.name} can fill a trip of this length, so nearby cities are treated as optional day trips unless your interests give a reason to stay overnight.`);
  }
  return assumptions;
}

/** Re-choose blank ends for the countries that will actually be planned. Typed cities stay. */
export function interpretRequestForCountries(input: TripRequest, interpreted: InterpretedRequest, countries: string[], places: Place[]): InterpretedRequest {
  if (countries.length === interpreted.countries.length && countries.every((code, index) => code === interpreted.countries[index])) {
    return interpreted;
  }
  const rescoped = interpretRequest({ ...input, countries }, places);
  const arrival = input.arrivalPlace ? interpreted.arrival : rescoped.arrival;
  const departure = input.departurePlace ? interpreted.departure : rescoped.departure;
  const pool = places.filter((p) => countries.map((c) => c.toUpperCase()).includes(p.countryCode) && !p.openData);
  const gateway = gatewayAssumptions({
    originPlace: input.originPlace,
    arrival,
    departure,
    typedArrival: input.arrivalPlace ? interpreted.arrival : null,
    typedDeparture: input.departurePlace ? interpreted.departure : null,
    countries,
    places: pool,
  });
  return {
    ...rescoped,
    arrival,
    departure,
    assumptions: tripAssumptions(input, arrival, rescoped.days, gateway),
  };
}
