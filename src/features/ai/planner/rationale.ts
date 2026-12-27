import type { PlanRationale } from "@/features/itineraries/types";
import { sortIssues, VALIDATION_STATUS_LABEL, type PlanIssue, type ValidationStatus } from "@/features/planning/assessment";
import type { DayPlan } from "@/features/planning/types";
import { haversineKm } from "@/lib/geo";
import { addDays, hoursOn } from "@/lib/opening-hours";
import { formatDuration } from "@/lib/units";
import type { Place } from "@/types/domain";
import type { SkeletonDay } from "./repair";
import type { TripProfile } from "./types";

const DAY_TRIP_KM = 15;

/**
 * The plan's rationale, written from the validated itinerary rather than from what the AI intended:
 * where nights are spent, how the bases connect (with the transport model's figures), what was checked,
 * what is estimated, and what still needs the traveller's attention.
 */
export function buildRationale(args: {
  dayPlans: DayPlan[];
  skeleton: SkeletonDay[];
  issues: PlanIssue[];
  profile: TripProfile;
  places: readonly Place[];
  tradeOffs: string[];
  changes: string[];
  startDate: string | null;
}): PlanRationale {
  const { dayPlans, skeleton, issues, profile, places, tradeOffs, changes, startDate } = args;
  const bySlug = new Map(places.map((p) => [p.slug, p]));
  const request = profile.request;

  const runs: { place: Place; nights: number }[] = [];
  for (const day of dayPlans) {
    if (!day.stay) continue;
    const last = runs.at(-1);
    if (last?.place.slug === day.stay.slug) last.nights++;
    else runs.push({ place: day.stay, nights: 1 });
  }
  const nights = (k: number) => `${k} night${k === 1 ? "" : "s"}`;
  const overnight = runs.length ? runs.map((r) => `${nights(r.nights)} in ${r.place.name}`).join(", ") + "." : "A single-day plan with no overnight stay.";

  const dayTrips: string[] = [];
  for (const day of dayPlans) {
    for (const stop of day.stops) {
      const city = stop.kind === "destination" ? stop : stop.parentSlug ? bySlug.get(stop.parentSlug) : undefined;
      if (!city || city.slug === day.base.slug || haversineKm(city.coordinates, day.base.coordinates) < DAY_TRIP_KM) continue;
      const text = `Day trip to ${city.name} from ${day.base.name} (day ${day.dayIndex + 1})`;
      if (!dayTrips.includes(text) && !dayTrips.some((t) => t.startsWith(`Day trip to ${city.name} `))) dayTrips.push(text);
    }
  }
  const destinations = [...runs.map((r) => `${r.place.name}: ${nights(r.nights)}`), ...dayTrips];

  const journeys = skeleton.filter((d) => d.journey);
  const route = journeys.length
    ? journeys
        .map(({ journey: j, dayIndex }) => {
          const onBoard = j!.onboardMin < j!.doorToDoorMin - 5 ? ` (${formatDuration(j!.onboardMin)} on board)` : "";
          return `Day ${dayIndex + 1}, ${j!.from} → ${j!.to}: ${j!.modeLabel}, about ${formatDuration(j!.doorToDoorMin)} door to door${onBoard}`;
        })
        .join("; ") + "."
    : "No intercity transfers.";

  const experiences = runs.map((r) => {
    const sights = dayPlans
      .filter((d) => d.base.slug === r.place.slug)
      .flatMap((d) => d.stops)
      .filter((p) => p.kind !== "destination")
      .sort((a, b) => (a.editorialPriority ?? 2) - (b.editorialPriority ?? 2) || (b.popularity ?? 0) - (a.popularity ?? 0));
    const names = [...new Set(sights.map((p) => p.name))].slice(0, 4);
    return names.length ? `${r.place.name}: ${names.join(", ")}` : `${r.place.name}: time to explore the city`;
  });

  const stops = dayPlans.flatMap((d) => d.stops.map((p) => ({ place: p, dayIndex: d.dayIndex }))).filter((s) => s.place.kind !== "destination");
  const unknownHours = [...new Set(stops.filter((s) => !s.place.openingHours).map((s) => s.place.name))];
  const datedChecks = startDate
    ? stops.filter((s) => {
        const hours = hoursOn(s.place.openingHours, dayDateOf(startDate, s.dayIndex));
        return hours?.status === "open" && hours.dated;
      }).length
    : 0;

  const verified: string[] = [];
  if (datedChecks) verified.push(`Opening hours checked against your dates for ${datedChecks} place${datedChecks === 1 ? "" : "s"}.`);
  const recorded = stops.length - unknownHours.length;
  if (!startDate && recorded) verified.push(`Typical opening hours recorded for ${recorded} of ${stops.length} places.`);

  const unverified: string[] = [];
  if (journeys.some((d) => d.journey!.basis !== "scheduled")) {
    unverified.push("Some intercity journey times are ATLAS estimates (typical speeds, station access and changes), not timetables. Check schedules before booking.");
  } else if (journeys.length) {
    unverified.push("Intercity journey times come from the live timetable for a typical departure. Check schedules before booking.");
  }
  if (!startDate) unverified.push("No start date, so weekly closures and seasonal hours could not be checked.");
  const openData = [...new Map(stops.filter((s) => s.place.sourceReliability === "open-data").map((s) => [s.place.slug, s.place])).values()];
  if (openData.length) {
    const dates = [...new Set(openData.map((p) => p.facts.retrievedAt).filter(Boolean))].sort();
    unverified.push(
      `${openData.length} place${openData.length === 1 ? " comes" : "s come"} from an open-data snapshot${dates.length ? ` (Wikidata, retrieved ${dates.join(", ")})` : ""}: not editorially checked, so visit lengths are estimates and opening times are unknown.`,
    );
  }
  if (unknownHours.length) unverified.push(`Opening hours not recorded for ${unknownHours.slice(0, 6).join(", ")}${unknownHours.length > 6 ? ` and ${unknownHours.length - 6} more` : ""}; their times are provisional.`);
  unverified.push("Ticket prices, availability and restaurant opening times are not checked.");

  const requiresBooking = [
    ...new Set(
      stops.flatMap(({ place }) => {
        const timedParts = (place.components ?? []).filter((c) => c.timedEntry).map((c) => c.name);
        if (place.timedEntry) return [`${place.name}: timed entry, book ahead`];
        return timedParts.length ? [`${place.name}: book ${timedParts.join(", ")} ahead`] : [];
      }),
    ),
  ];

  const userProvided = [
    ...profile.extractedPreferences.map((p) => `You asked: ${p}`),
    ...profile.explicitExclusions.map((e) => `Excluded at your request: ${e}`),
    request.arrivalHour !== null ? `Arrival around ${clock(request.arrivalHour)}` : "Arrival time not given: the first day is kept light.",
    request.departureHour !== null ? `Departure around ${clock(request.departureHour)}` : "Departure time not given: the last day is kept light.",
  ];

  const attention = sortIssues(issues.filter((i) => i.severity !== "low")).slice(0, 10).map((i) => `${severityLabel(i.severity)}: ${i.message}`);

  // Limits mirror the saved trip schema, so long user text or many stops can't fail the save.
  const fit = (items: string[], count: number, length = 400) => items.slice(0, count).map((s) => clipText(s, length));
  return {
    destinations: fit(destinations, 12),
    overnight: clipText(overnight, 800),
    route: clipText(route, 1200),
    experiences: fit(experiences, 16, 300),
    tradeOffs: fit(tradeOffs, 10),
    unverified: fit(unverified, 12),
    attention: fit(attention, 12),
    verified: fit(verified, 12),
    requiresBooking: fit(requiresBooking, 16),
    userProvided: fit(userProvided, 12),
    changes: fit(changes, 24),
  };
}

function clipText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

const dayDateOf = (start: string, index: number) => addDays(start, index);
const clock = (hour: number) => `${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.round((hour % 1) * 60)).padStart(2, "0")}`;
const severityLabel = (s: PlanIssue["severity"]) => s[0].toUpperCase() + s.slice(1);

/** Claims an AI summary may only make when validation found nothing to fix. */
const OVERCLAIM =
  /\b(fully|completely|entirely|totally)\s+(feasible|validated|verified|realistic|achievable)\b|\b(is|are|remains?|looks?)\s+(feasible|realistic|achievable|validated|verified|well[- ]paced)\b|\bno (major |significant )?(issues|problems|conflicts|concerns)\b|\bwithout (any )?(issues|problems|conflicts)\b|\bperfect(ly)?\b/i;

/**
 * Keeps the AI's summary honest: when the plan isn't ready, sentences claiming it is feasible or
 * validated are removed and the validation status leads.
 */
export function sanitizeSummary(summary: string, status: ValidationStatus, issues: readonly PlanIssue[]): string {
  if (status === "ready") return summary;
  const sentences = summary.split(/(?<=[.!?])\s+/).filter((s) => s.trim() && !OVERCLAIM.test(s));
  const blocking = issues.filter((i) => i.severity === "critical" || i.severity === "high").length;
  const warnings = issues.filter((i) => i.severity === "medium").length;
  const lead =
    status === "needs-attention"
      ? `${VALIDATION_STATUS_LABEL[status]}: ${blocking} issue${blocking === 1 ? "" : "s"} to resolve before this plan is ready.`
      : status === "ready-with-warnings"
        ? `${VALIDATION_STATUS_LABEL[status]}: ${warnings} point${warnings === 1 ? "" : "s"} to review.`
        : `${VALIDATION_STATUS_LABEL[status]}: some details (dates or opening hours) are missing, so parts of this plan could not be checked.`;
  return [lead, ...sentences].join(" ").trim();
}
