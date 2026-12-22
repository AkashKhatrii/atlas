import "server-only";
import { z } from "zod";
import { addDays, weekdayName } from "@/lib/opening-hours";
import { completeJson, type LlmUsage } from "../llm";
import type { ProposedDay, ProposedRoute, ResearchDossier, TripProfile, ValidationIssue } from "./types";

const daysSchema = z.object({
  days: z
    .array(
      z.object({
        dayIndex: z.number().int().min(0).max(20),
        baseSlug: z.string().min(1).max(80),
        staySlug: z.string().min(1).max(80).nullable(),
        summary: z.string().min(1).max(320),
        diningNote: z.string().max(300).optional(),
        stops: z
          .array(
            z.object({
              slug: z.string().min(1).max(80),
              why: z.string().min(1).max(240),
              tip: z.string().max(220).optional(),
            }),
          )
          .max(6),
      }),
    )
    .min(1)
    .max(21),
});

function dayDates(startDate: string | null, count: number) {
  return Array.from({ length: count }, (_, i) => {
    const date = startDate ? addDays(startDate, i) : null;
    return { dayIndex: i, date, weekday: date ? weekdayName(date) : null };
  });
}

/**
 * Stage 4: Build the day-by-day itinerary (also used for bounded refinement when Stage 5 finds issues).
 */
export async function buildDayPlans(
  profile: TripProfile,
  dossier: ResearchDossier,
  route: ProposedRoute,
  revision?: { previous: ProposedDay[]; issues: ValidationIssue[] },
  signal?: AbortSignal,
): Promise<{ days: ProposedDay[]; usage: LlmUsage }> {
  const calendar = dayDates(profile.request.startDate, profile.request.days);

  const res = await completeJson(
    {
      system: [
        "You are Stage 4 of ATLAS's travel planner: build a realistic, geographically coherent day-by-day itinerary.",
        "Use ONLY `slug` values from the provided `candidates` list. Never invent slugs.",
        `Produce exactly ${profile.request.days} days with dayIndex 0..${profile.request.days - 1}.`,
        "Respect weeklyClosures and openingHours: NEVER place a stop on a weekday it is closed.",
        "Respect explicitExclusions strictly. Never repeat the same stop slug on two different days.",
        "Keep arrival and departure days lighter. Leave breathing room; do not pack every hour. Put evening-only stops (bestTime: 'evening') last.",
        "Never fabricate opening hours, ticket prices, or specific unverified restaurant names; use sourced dining areas for diningNote.",
        "Return JSON: { days: [{ dayIndex, baseSlug, staySlug, summary, diningNote?, stops: [{ slug, why, tip? }] }] }.",
      ].join(" "),
      user: JSON.stringify({
        profile: {
          days: profile.request.days,
          pace: profile.request.pace,
          mode: profile.request.mode,
          travelers: profile.request.travelers,
          interests: profile.request.interests,
          exclusions: profile.explicitExclusions,
          walkingTolerance: profile.request.walkingTolerance,
          arrivalTime: profile.request.arrivalHour,
          departureTime: profile.request.departureHour,
          instructions: profile.instructions,
        },
        calendar,
        route,
        candidates: dossier.candidates,
        diningAreas: dossier.briefs.flatMap((b) => b.diningAreas).slice(0, 10),
        ...(revision
          ? {
              refinementRequired: {
                instruction: "Fix every critical issue below while keeping the rest of the itinerary intact.",
                issues: revision.issues,
                previousDays: revision.previous,
              },
            }
          : {}),
      }),
      maxTokens: 3200,
      timeoutMs: 55_000,
      signal,
    },
    (raw) => daysSchema.parse(raw),
  );

  return { days: res.data.days, usage: res.usage };
}
