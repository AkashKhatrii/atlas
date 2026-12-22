import "server-only";
import { createTrip } from "@/features/itineraries/operations";
import type { AiPlanMeta, Trip, TripDay, TripStop } from "@/features/itineraries/types";
import { scheduleDay } from "@/features/planning/schedule";
import { createTravelLookup } from "@/features/planning/travel";
import { validatePlan } from "@/features/planning/validate";
import type { DayPlan, QualityReport, TravelLookup } from "@/features/planning/types";
import { hoursOn, weekdayName } from "@/lib/opening-hours";
import { uid } from "@/lib/utils";
import type { Place } from "@/types/domain";
import type { ProposedDay, ProposedRoute, TripProfile, ValidationIssue } from "./types";
import { dayDate } from "@/features/planning/schedule";

function matchesExclusion(place: Place, exclusions: string[]): boolean {
  const lower = exclusions.map((e) => e.toLowerCase());
  if (lower.includes("religious") && place.religious) return true;
  if (lower.includes("museum") && place.category === "museum") return true;
  if (lower.includes("theme-park") && place.themePark) return true;
  const slug = place.slug.toLowerCase();
  const name = place.name.toLowerCase();
  return lower.some((ex) => ex.length >= 4 && (slug.includes(ex) || name.includes(ex)));
}

/**
 * Stage 5: Deterministic ATLAS validation.
 * Maps the AI's proposed days onto ATLAS's `DayPlan` and `Trip` models,
 * then checks every stop against real catalogue slugs, exclusions, opening hours,
 * closed weekdays, travel times, and daily capacity.
 */
export function validateProposedItinerary(args: {
  proposedDays: ProposedDay[];
  route: ProposedRoute;
  profile: TripProfile;
  places: Place[];
  countryNames: Record<string, string>;
  travel?: TravelLookup;
  aiPlan?: AiPlanMeta;
}): {
  trip: Trip;
  dayPlans: DayPlan[];
  quality: QualityReport;
  issues: ValidationIssue[];
} {
  const { proposedDays, route, profile, places, countryNames, aiPlan } = args;
  const travel = args.travel ?? createTravelLookup();
  const bySlug = new Map(places.map((p) => [p.slug, p]));
  const issues: ValidationIssue[] = [];
  const seenStops = new Set<string>();

  if (proposedDays.length !== profile.request.days) {
    issues.push({
      severity: "critical",
      code: "wrong-day-count",
      message: `Expected ${profile.request.days} days, got ${proposedDays.length}.`,
    });
  }

  const fallbackBase =
    places.find((p) => p.kind === "destination" && profile.request.countries.includes(p.countryCode)) ?? places[0];

  const dayPlans: DayPlan[] = [];
  const tripDays: TripDay[] = [];
  let previousStay: Place | null = null;

  for (let i = 0; i < profile.request.days; i++) {
    const proposed = proposedDays.find((d) => d.dayIndex === i) ?? proposedDays[i];
    const base: Place = (proposed && bySlug.get(proposed.baseSlug)) || previousStay || fallbackBase;
    const stay: Place | null =
      i < profile.request.days - 1
        ? (proposed?.staySlug ? bySlug.get(proposed.staySlug) : null) ?? base
        : null;
    const date = dayDate(profile.request, i);

    const validStops: Place[] = [];
    const tripStops: TripStop[] = [];

    for (const s of proposed?.stops ?? []) {
      const place = bySlug.get(s.slug);
      if (!place) {
        issues.push({
          severity: "critical",
          dayIndex: i,
          slug: s.slug,
          code: "unknown-slug",
          message: `Day ${i + 1}: "${s.slug}" is not a valid ATLAS catalogue slug.`,
        });
        continue;
      }
      if (seenStops.has(place.slug)) {
        issues.push({
          severity: "warning",
          dayIndex: i,
          slug: place.slug,
          code: "duplicate-stop",
          message: `Day ${i + 1}: ${place.name} is already planned on an earlier day.`,
        });
        continue;
      }
      if (matchesExclusion(place, profile.explicitExclusions)) {
        issues.push({
          severity: "critical",
          dayIndex: i,
          slug: place.slug,
          code: "excluded",
          message: `Day ${i + 1}: ${place.name} violates the traveller's explicit exclusion.`,
        });
        continue;
      }
      const open = hoursOn(place.openingHours, date);
      if (open?.status === "closed" && date) {
        issues.push({
          severity: "critical",
          dayIndex: i,
          slug: place.slug,
          code: "closed-day",
          message: `Day ${i + 1} (${weekdayName(date)}): ${place.name} is closed on ${weekdayName(date)}s (${place.openingHours!.label}).`,
        });
      }
      seenStops.add(place.slug);
      validStops.push(place);
      tripStops.push({
        id: uid("stop"),
        placeSlug: place.slug,
        aiNote: [s.why, s.tip].filter(Boolean).join(" "),
      });
    }

    if (validStops.length === 0) {
      issues.push({
        severity: "critical",
        dayIndex: i,
        code: "empty-day",
        message: `Day ${i + 1} has no valid stops.`,
      });
    }

    const start = previousStay ?? base;
    const inbound = previousStay && previousStay.slug !== base.slug ? travel(previousStay, base, profile.request.mode).durationMin : 0;
    const scheduled = scheduleDay(validStops, base, stay, profile.request, travel, i, inbound);

    for (const out of scheduled.outsideHours) {
      const alreadyFlagged = issues.some((iss) => iss.dayIndex === i && iss.slug === out.slug && iss.code === "closed-day");
      if (!alreadyFlagged) {
        issues.push({
          severity: "critical",
          dayIndex: i,
          slug: out.slug,
          code: "outside-hours",
          message: `Day ${i + 1}: ${out.name} cannot be visited within its recorded opening hours (${out.openingHours?.label ?? "recorded"}).`,
        });
      }
    }

    if (scheduled.travelMin > (profile.request.pace === "relaxed" ? 180 : 240)) {
      issues.push({
        severity: "warning",
        dayIndex: i,
        code: "heavy-travel",
        message: `Day ${i + 1} has about ${scheduled.travelMin} min of estimated travel.`,
      });
    }

    const regionName = route.bases.find((b) => b.baseSlug === base.slug)?.regionName ?? base.region;
    dayPlans.push({
      dayIndex: i,
      regionName,
      base,
      start,
      stay,
      stops: validStops,
      travelMin: scheduled.travelMin,
      visitHours: scheduled.visitHours,
      note: proposed?.summary ?? `Based in ${base.name}.`,
    });

    tripDays.push({
      id: uid("day"),
      summary: proposed?.summary,
      aiNote: proposed?.summary,
      diningNote: proposed?.diningNote,
      stay: stay?.slug,
      stops: tripStops,
    });

    previousStay = stay ?? base;
  }

  const quality = validatePlan(dayPlans, profile.request, travel, [], countryNames);
  const criticalCount = issues.filter((i) => i.severity === "critical").length;
  // Never award a high score to an itinerary with critical feasibility failures.
  const cappedScore = criticalCount > 0 ? Math.min(quality.score, Math.max(35, 65 - criticalCount * 10)) : quality.score;
  const finalQuality: QualityReport = {
    ...quality,
    score: cappedScore,
    warnings: [...new Set([...quality.warnings, ...issues.map((i) => i.message)])],
  };

  const titleCountries = profile.request.countries.map((c) => countryNames[c] ?? c).join(" & ");
  const baseTrip = createTrip({
    name: profile.request.name || `${titleCountries} · ${profile.request.days} days`,
    startDate: profile.request.startDate,
    dayCount: profile.request.days,
    travelers: profile.request.travelers,
    defaultMode: profile.request.mode,
  });

  const trip: Trip = {
    ...baseTrip,
    days: tripDays,
    notes: route.routeRationale,
    instructions: profile.instructions || undefined,
    preferences: {
      interests: [...profile.request.interests],
      exclusions: [...profile.explicitExclusions],
      preferences: [...profile.extractedPreferences],
      firstVisit: profile.request.firstVisit,
      party: profile.request.party,
    },
    planningMode: "ai",
    aiPlan,
  };

  return { trip, dayPlans, quality: finalQuality, issues };
}
