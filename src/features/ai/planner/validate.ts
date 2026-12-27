import "server-only";
import { createTrip } from "@/features/itineraries/operations";
import type { AiPlanMeta, Trip, TripDay, TripStop } from "@/features/itineraries/types";
import { dedupeIssues, scoreWithIssues, toTripValidation, type PlanIssue } from "@/features/planning/assessment";
import { requestedRepeats } from "@/features/planning/experiences";
import { scheduleDay } from "@/features/planning/schedule";
import { createTravelLookup } from "@/features/planning/travel";
import { validatePlan } from "@/features/planning/validate";
import type { DayPlan, QualityReport, TravelLookup } from "@/features/planning/types";
import { uid } from "@/lib/utils";
import type { Place } from "@/types/domain";
import { matchesExclusion } from "./repair";
import type { ProposedDay, ProposedRoute, TripProfile } from "./types";

/**
 * Stage 5: deterministic validation of a (repaired) AI itinerary with the same validator Standard
 * Planning uses. It reports; it doesn't change the plan (that is `repairProposedDays`).
 */
export function validateProposedItinerary(args: {
  proposedDays: ProposedDay[];
  route: ProposedRoute;
  profile: TripProfile;
  places: Place[];
  countryNames: Record<string, string>;
  travel?: TravelLookup;
  aiPlan?: AiPlanMeta;
  /** Issues already found (and resolved) by the repair step, kept for transparency. */
  priorIssues?: PlanIssue[];
}): {
  trip: Trip;
  dayPlans: DayPlan[];
  quality: QualityReport;
  issues: PlanIssue[];
} {
  const { proposedDays, route, profile, places, countryNames, aiPlan } = args;
  const travel = args.travel ?? createTravelLookup();
  const bySlug = new Map(places.map((p) => [p.slug, p]));
  const local: PlanIssue[] = [...(args.priorIssues ?? [])];

  if (proposedDays.length !== profile.request.days) {
    local.push({ severity: "critical", code: "wrong-day-count", message: `Expected ${profile.request.days} days, got ${proposedDays.length}.` });
  }

  const fallbackBase = places.find((p) => p.kind === "destination" && profile.request.countries.includes(p.countryCode)) ?? places[0];
  const dayPlans: DayPlan[] = [];
  const tripDays: TripDay[] = [];
  let previousStay: Place | null = null;

  for (let i = 0; i < profile.request.days; i++) {
    const proposed = proposedDays.find((d) => d.dayIndex === i) ?? proposedDays[i];
    const base: Place = (proposed && bySlug.get(proposed.baseSlug)) || previousStay || fallbackBase;
    const stay: Place | null = i < profile.request.days - 1 ? ((proposed?.staySlug ? bySlug.get(proposed.staySlug) : null) ?? base) : null;
    const stops: Place[] = [];
    const tripStops: TripStop[] = [];

    for (const s of proposed?.stops ?? []) {
      const place = bySlug.get(s.slug);
      if (!place) {
        local.push({ severity: "critical", code: "unknown-slug", dayIndex: i, slug: s.slug, message: `Day ${i + 1}: "${s.slug}" is not an ATLAS catalogue place.` });
        continue;
      }
      if (matchesExclusion(place, profile.explicitExclusions)) {
        local.push({ severity: "critical", code: "excluded", dayIndex: i, slug: place.slug, message: `Day ${i + 1}: ${place.name} is excluded by the traveller's instructions.` });
      }
      stops.push(place);
      tripStops.push({ id: uid("stop"), placeSlug: place.slug, aiNote: [s.why, s.tip].filter(Boolean).join(" ") });
    }

    const start = previousStay ?? (i === 0 ? profile.request.arrival : null) ?? base;
    const inbound = start.slug !== base.slug ? travel(start, base, profile.request.mode).durationMin : 0;
    // The last day's time must also cover the journey to the departure point, so the validator counts it.
    const returnTo = stay ?? (i === profile.request.days - 1 ? profile.request.departure : null);
    const scheduled = scheduleDay(stops, base, returnTo, profile.request, travel, i, inbound);
    dayPlans.push({
      dayIndex: i,
      regionName: route.bases.find((b) => b.baseSlug === base.slug)?.regionName ?? base.region,
      base,
      start,
      stay,
      stops,
      travelMin: scheduled.travelMin,
      visitHours: scheduled.visitHours,
      note: proposed?.summary ?? `Based in ${base.name}.`,
    });
    tripDays.push({ id: uid("day"), summary: proposed?.summary, aiNote: proposed?.summary, diningNote: proposed?.diningNote, stay: stay?.slug, stops: tripStops });
    previousStay = stay ?? base;
  }

  const shared = validatePlan(dayPlans, profile.request, travel, [], countryNames, {
    allowRepeats: requestedRepeats(profile.instructions, places),
  });
  const issues = dedupeIssues([...local, ...shared.issues]);
  const blocking = local.some((i) => i.severity === "critical" || i.severity === "high");
  const quality: QualityReport = {
    ...shared,
    issues,
    score: Math.min(shared.score, scoreWithIssues(100, issues)),
    status: blocking ? "needs-attention" : shared.status,
    warnings: [...new Set([...shared.warnings, ...local.filter((i) => i.severity !== "low").map((i) => i.message)])],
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
    arrivalSlug: profile.request.arrival?.slug,
    departureSlug: profile.request.departure?.slug,
    days: tripDays,
    notes: [route.routeRationale, ...profile.request.assumptions].filter(Boolean).join(" ").slice(0, 5000),
    instructions: profile.instructions || undefined,
    preferences: {
      interests: [...profile.request.interests],
      exclusions: profile.explicitExclusions.slice(0, 20).map((s) => s.slice(0, 80)),
      preferences: profile.extractedPreferences.slice(0, 20).map((s) => s.slice(0, 120)),
      firstVisit: profile.request.firstVisit,
      party: profile.request.party,
    },
    planningMode: "ai",
    aiPlan,
    validation: toTripValidation(quality),
  };

  return { trip, dayPlans, quality, issues };
}
