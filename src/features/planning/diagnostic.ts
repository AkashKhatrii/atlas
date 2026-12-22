import type { Place } from "@/types/domain";
import { dayTripFits } from "./feasibility";
import { isExcluded } from "./preferences";
import { destinationSignificance, experienceRole, isGeographicLandmark } from "./significance";
import type { DayPlan, InterpretedRequest, SelectedRegion, TravelLookup } from "./types";

export interface CoverageDiagnostic {
  considered: { slug: string; significance: number; role: string }[];
  selected: string[];
  excluded: { slug: string; reason: string }[];
  categories: Record<string, number>;
  overlaps: string[];
  omittedMajor: { slug: string; reason: string }[];
}

function exclusionReason(
  place: Place,
  bases: Place[],
  regions: SelectedRegion[],
  request: InterpretedRequest,
  travel: TravelLookup,
): string {
  if (isExcluded(place, request)) return place.closedUntil ? "temporarily closed" : "traveller exclusion";
  if (isGeographicLandmark(place)) return "overlapping landmark experience";
  const reachable = bases.some((base) => dayTripFits(base, place, travel, request, 8) || base.slug === place.slug);
  if (!reachable) return "travel constraints";
  if (request.interests.length && !request.interests.includes(place.category) && place.editorialPriority !== 1) return "preferences";
  const inChosenRegion = regions.some((region) => region.cluster.places.some((member) => member.slug === place.slug) || region.base.region === place.region);
  if (!inChosenRegion) return "duration";
  if (request.days < 5 && place.editorialPriority !== 1) return "duration";
  return "ranking";
}

export function buildCoverageDiagnostic(
  places: Place[],
  regions: SelectedRegion[],
  days: DayPlan[],
  request: InterpretedRequest,
  travel: TravelLookup,
): CoverageDiagnostic {
  const pool = places.filter((place) => request.countries.includes(place.countryCode) && !place.openData);
  const selected = [...new Set(days.flatMap((day) => day.stops.map((stop) => stop.slug)))];
  const selectedSet = new Set(selected);
  const bases = regions.map((region) => region.base);
  const considered = pool
    .filter((place) => destinationSignificance(place) >= 50 || place.editorialPriority === 1)
    .sort((a, b) => destinationSignificance(b) - destinationSignificance(a) || a.slug.localeCompare(b.slug))
    .slice(0, 32)
    .map((place) => ({ slug: place.slug, significance: destinationSignificance(place), role: experienceRole(place) }));

  const excluded: CoverageDiagnostic["excluded"] = [];
  const omittedMajor: CoverageDiagnostic["omittedMajor"] = [];
  for (const place of pool) {
    if (selectedSet.has(place.slug)) continue;
    const reason = exclusionReason(place, bases, regions, request, travel);
    excluded.push({ slug: place.slug, reason });
    if (place.editorialPriority === 1 || destinationSignificance(place) >= 60) omittedMajor.push({ slug: place.slug, reason });
  }

  const categories: Record<string, number> = {};
  for (const day of days) {
    for (const stop of day.stops) categories[stop.category] = (categories[stop.category] ?? 0) + 1;
  }

  const overlaps: string[] = [];
  for (const day of days) {
    for (const stop of day.stops) {
      if (!isGeographicLandmark(stop)) continue;
      const related = day.stops.find((other) => other.slug !== stop.slug && (other.slug === stop.parentSlug || other.parentSlug === stop.parentSlug));
      if (related) overlaps.push(`${stop.slug} overlaps ${related.slug}`);
    }
  }

  return { considered, selected, excluded: excluded.slice(0, 40), categories, overlaps, omittedMajor: omittedMajor.slice(0, 16) };
}
