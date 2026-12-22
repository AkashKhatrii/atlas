import type { Place } from "@/types/domain";
import type { PlannedTrip } from "./types";

export interface CritiqueSuggestion {
  op: "replace-stop" | "drop-stop" | "note";
  dayIndex: number;
  fromSlug?: string;
  toSlug?: string;
  note?: string;
}

export interface CritiqueResult {
  accepted: CritiqueSuggestion[];
  rejected: { suggestion: CritiqueSuggestion; reason: string }[];
}

/**
 * AI may only propose structured edits. Every suggestion is checked against
 * the catalogue and the existing plan; invented places or days are rejected.
 */
export function reviewCritique(plan: PlannedTrip, places: Place[], suggestions: CritiqueSuggestion[]): CritiqueResult {
  const bySlug = new Map(places.map((p) => [p.slug, p]));
  const accepted: CritiqueSuggestion[] = [];
  const rejected: CritiqueResult["rejected"] = [];

  for (const suggestion of suggestions) {
    const day = plan.days[suggestion.dayIndex];
    if (!day) {
      rejected.push({ suggestion, reason: "That day is not in the itinerary." });
      continue;
    }
    if (suggestion.op === "note") {
      if (!suggestion.note?.trim()) rejected.push({ suggestion, reason: "A note suggestion needs text." });
      else accepted.push(suggestion);
      continue;
    }
    if (suggestion.fromSlug && !day.stops.some((s) => s.slug === suggestion.fromSlug)) {
      rejected.push({ suggestion, reason: "The stop to change is not on that day." });
      continue;
    }
    if (suggestion.op === "replace-stop") {
      const next = suggestion.toSlug ? bySlug.get(suggestion.toSlug) : undefined;
      if (!next || next.openData) {
        rejected.push({ suggestion, reason: "Replacement places must be curated catalogue places." });
        continue;
      }
      if (!plan.request.countries.includes(next.countryCode)) {
        rejected.push({ suggestion, reason: "Replacement places must stay inside the chosen countries." });
        continue;
      }
    }
    accepted.push(suggestion);
  }

  return { accepted, rejected };
}
