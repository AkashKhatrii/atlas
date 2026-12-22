import { diningSuggestions, researchFindingsFor } from "@/features/research";
import type { Trip, TripDay, TripStop } from "@/features/itineraries/types";
import type { DayPlan, InterpretedRequest } from "./types";

function periodLabel(index: number, total: number): string {
  if (total <= 1) return "Today";
  if (index === 0) return "Morning";
  if (index === total - 1) return "Evening";
  return "Afternoon";
}

function stopActivities(stop: DayPlan["stops"][number]): string[] {
  const activities = [
    ...stop.highlights.slice(0, 3),
    stop.recommendedDuration ? `Allow ${stop.recommendedDuration.label}` : "",
  ].filter(Boolean);
  return activities.slice(0, 4);
}

function stopAiNote(stop: DayPlan["stops"][number], request: InterpretedRequest): string {
  const findings = researchFindingsFor(stop.slug, request.countries)
    .slice(0, 2)
    .map((finding) => finding.claim);
  const duration = stop.recommendedDuration ? `Suggested visit: ${stop.recommendedDuration.label}.` : "";
  const tips = stop.tips[0] ? stop.tips[0] : "";
  return [duration, tips, ...findings].filter(Boolean).join(" ");
}

export function annotateTrip(trip: Trip, days: DayPlan[], request: InterpretedRequest): Trip {
  const dining = diningSuggestions(request.countries);
  return {
    ...trip,
    preferences: {
      interests: request.interests,
      exclusions: request.exclusions ?? [],
      preferences: request.preferences ?? [],
      firstVisit: request.firstVisit,
      party: request.party,
    },
    days: trip.days.map((day, index) => annotateDay(day, days[index], request, dining[index % Math.max(1, dining.length)]?.name)),
  };
}

function annotateDay(
  day: TripDay,
  plan: DayPlan | undefined,
  request: InterpretedRequest,
  diningArea?: string,
): TripDay {
  if (!plan) return day;
  const names = plan.stops.map((stop) => stop.name);
  const summary = names.length
    ? `${plan.regionName}: ${names.join(", ")}.`.slice(0, 500)
    : `A lighter day based in ${plan.base.name}.`;
  const sequence = plan.stops
    .map((stop, index) => `${periodLabel(index, plan.stops.length)}: ${stop.name}`)
    .join(". ");
  const diningNote = diningArea
    ? `If you want a meal nearby, ${diningArea} is a practical area to look. Individual restaurant names, prices and tables are not stored.`
    : undefined;
  return {
    ...day,
    summary,
    aiNote: [sequence, plan.note].filter(Boolean).join(" ").slice(0, 2000),
    diningNote,
    stops: day.stops.map((stop) => annotateStop(stop, plan, request)),
  };
}

function annotateStop(stop: TripStop, plan: DayPlan, request: InterpretedRequest): TripStop {
  const place = plan.stops.find((item) => item.slug === stop.placeSlug);
  if (!place) return stop;
  return {
    ...stop,
    activities: stopActivities(place),
    aiNote: stopAiNote(place, request).slice(0, 2000),
  };
}
