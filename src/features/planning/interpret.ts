import type { Place } from "@/types/domain";
import { gatewayScore, isBaseEligible } from "./metadata";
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
  const arrival = findPlace(input.arrivalPlace, pool, countries) ?? pickGateway(pool, countries[0]);
  const departure = findPlace(input.departurePlace, pool, countries);
  const assumptions: string[] = [];

  if (!input.arrivalPlace) {
    assumptions.push(
      arrival
        ? `Arrival city was not given, so the plan assumes you start in ${arrival.name}.`
        : "Arrival city was not given and no gateway town is available.",
    );
  }
  if (!input.arrivalTime) assumptions.push("Arrival time was not given, so the first day is kept lighter.");
  else assumptions.push(`Arrival time ${input.arrivalTime} is used to keep the first day realistic.`);
  if (!input.departurePlace) {
    assumptions.push("Departure city was not given, so the last day stays in the final region and leaves a travel buffer.");
  }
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
