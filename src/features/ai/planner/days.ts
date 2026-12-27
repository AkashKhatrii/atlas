import "server-only";
import { z } from "zod";
import { addDays, weekdayName } from "@/lib/opening-hours";
import { completeJson, type LiveAiEngine, type LlmUsage } from "../llm";
import type { SkeletonDay } from "./repair";
import type { ProposedDay, ProposedRoute, ResearchDossier, TripProfile, ValidationIssue } from "./types";

const clip = (max: number) => (s: string) => s.slice(0, max);

const daysSchema = z.object({
  days: z
    .array(
      z.object({
        dayIndex: z.number().int().min(0).max(20),
        baseSlug: z.string().min(1).max(80),
        staySlug: z.string().min(1).max(80).nullable(),
        summary: z.string().min(1).transform(clip(480)),
        diningNote: z.string().transform(clip(480)).optional(),
        stops: z
          .array(
            z.object({
              slug: z.string().min(1).max(80),
              why: z.string().min(1).transform(clip(400)),
              tip: z.string().transform(clip(360)).optional(),
            }),
          )
          .transform((arr) => arr.slice(0, 8)),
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
  revision?: { previous: ProposedDay[]; issues: ValidationIssue[]; ratingReason?: string; missing?: string[]; feedback?: string },
  signal?: AbortSignal,
  skeleton?: SkeletonDay[],
  engine?: LiveAiEngine,
  model?: string,
  history?: { role: "user" | "assistant"; content: string }[],
): Promise<{ days: ProposedDay[]; usage: LlmUsage; reply: string; requestUser: string; sentUser: string }> {
  const calendar = skeleton ?? dayDates(profile.request.startDate, profile.request.days);
  const requestUser = JSON.stringify({
    profile: {
      days: profile.request.days,
      pace: profile.request.pace,
      mode: profile.request.mode,
      travelers: profile.request.travelers,
      firstVisit: profile.request.firstVisit,
      interests: profile.request.interests,
      exclusions: profile.explicitExclusions,
      walkingTolerance: profile.request.walkingTolerance,
      arrival: profile.request.arrival?.slug ?? null,
      departure: profile.request.departure?.slug ?? null,
      arrivalTime: profile.request.arrivalHour,
      departureTime: profile.request.departureHour,
      instructions: profile.instructions,
    },
    calendar,
    route,
    candidates: dossier.candidates,
    diningAreas: dossier.briefs.flatMap((b) => b.diningAreas).slice(0, 10),
  });
  const refinement = revision
    ? {
        refinementRequired: {
          instruction: "Fix every issue below while keeping the rest of the itinerary intact.",
          issues: revision.issues.map((i) => ({ severity: i.severity, day: i.dayIndex !== undefined ? i.dayIndex + 1 : undefined, slug: i.slug, message: i.message })),
          ...(history?.length ? {} : { previousDays: revision.previous }),
          ...(revision.ratingReason ? { ratingReason: revision.ratingReason } : {}),
          ...(revision.missing?.length ? { missing: revision.missing } : {}),
          ...(revision.feedback ? { feedback: revision.feedback } : {}),
        },
      }
    : null;
  const sentUser = !refinement
    ? requestUser
    : history?.length
      ? JSON.stringify(refinement)
      : JSON.stringify({ ...JSON.parse(requestUser), ...refinement });

  const res = await completeJson(
    {
      system: [
        "You are Stage 4 of ATLAS's travel planner: build a realistic, geographically coherent day-by-day itinerary.",
        "Use ONLY `slug` values from the provided `candidates` list. Never invent slugs.",
        `Produce exactly ${profile.request.days} days with dayIndex 0..${profile.request.days - 1}.`,
        "Respect weeklyClosures and openingHours: NEVER place a stop on a weekday it is closed.",
        "Respect explicitExclusions strictly. Never repeat the same stop slug on two different days.",
        "Keep arrival and departure days lighter — usually 1 easy local stop near the base rather than leaving the day empty, unless arrival is late evening or departure is early morning. Leave breathing room; do not pack every hour. Put evening-only stops (bestTime: 'evening') last.",
        "Day 1 starts in the arrival city. When arrivalTime is null and the trip is longer than one day, the first night stays in the arrival city: Day 1 is arrival plus only light local sightseeing, and any onward journey starts the next morning. When the calendar journey leaves that city for the first overnight base, the day is that journey plus only light sightseeing after arrival. Do not describe Day 1 as beginning in the hotel city with no journey. The last day ends with the journey to the departure city when the last base is elsewhere.",
        "The calendar is fixed by ATLAS: each day's wakeIn/sleepIn is where the night is spent (use sleepIn as staySlug) and `journey` is ATLAS's door-to-door estimate for a transfer.",
        "On a 'transfer' day plan only light sightseeing at the destination after arrival; no long excursions. Never state journey times other than the ones given.",
        "Candidates with `overnight: true` are done as an overnight trip that includes the night's accommodation (e.g. a cruise with cabins). Schedule one on the day whose sleepIn is its parent base, as that afternoon's main stop (a transfer day is fine), and say in the summary that the night is spent on it and it continues the next morning. Do not add it again on the next day.",
        "A child attraction seen inside another (e.g. a chapel within a museum visit) is not a separate stop. Do not plan the same attraction twice unless the instructions ask for it.",
        "Headline sights (candidates with priority 1) are the places a first-time visitor expects. When the traveller asks for classic highlights, include the headline sights that fit the route and pace, each on its own unhurried day, rather than substituting easier stops. Pace limits how many you add, not whether you include them.",
        "Never fabricate opening hours, ticket prices, availability, or specific unverified restaurant names. If `diningAreas` is empty, omit diningNote entirely; otherwise write diningNote using only names from `diningAreas`.",
        "Keep every summary, why, and tip concise (one short sentence) and ensure strictly valid JSON.",
        "Return JSON: { days: [{ dayIndex, baseSlug, staySlug, summary, diningNote?, stops: [{ slug, why, tip? }] }] }.",
      ].join(" "),
      user: sentUser,
      maxTokens: 6000,
      timeoutMs: 75_000,
      engine,
      model,
      effort: "medium",
      signal,
      history,
    },
    (raw) => daysSchema.parse(raw),
  );

  const diningAreas = dossier.briefs.flatMap((b) => b.diningAreas);
  return { days: keepSourcedDining(res.data.days, diningAreas.length > 0), usage: res.usage, reply: res.reply, requestUser, sentUser };
}

/**
 * Dining notes must come from the sourced dining areas. With none supplied, any note the model wrote is
 * unsourced, so it is removed here rather than left to the prompt.
 */
export function keepSourcedDining<T extends { diningNote?: string }>(days: T[], hasDiningAreas: boolean): T[] {
  if (hasDiningAreas) return days;
  return days.map((d) => {
    if (d.diningNote === undefined) return d;
    const { diningNote: _unsourced, ...rest } = d;
    return rest as T;
  });
}
