import "server-only";
import { z } from "zod";
import { intercityBudgetMin, type journeyMatrix } from "@/features/planning/route-quality";
import { maxDayTripMin } from "@/features/planning/travel";
import { completeJson, type LiveAiEngine, type LlmUsage } from "../llm";
import type { ProposedRoute, ResearchDossier, TripProfile } from "./types";

type JourneyTime = ReturnType<typeof journeyMatrix>[number];

const clip = (max: number) => (s: string) => s.slice(0, max);

const routeSchema = z.object({
  bases: z
    .array(
      z.object({
        baseSlug: z.string().min(1).max(80),
        nights: z.number().int().min(0).max(21),
        regionName: z.string().min(1).transform(clip(120)),
        why: z.string().min(1).transform(clip(400)),
      }),
    )
    .min(1)
    .transform((arr) => arr.slice(0, 10)),
  excluded: z
    .array(
      z.object({
        slugOrName: z.string().min(1).transform(clip(120)),
        reason: z.string().min(1).transform(clip(300)),
      }),
    )
    .default([])
    .transform((arr) => arr.slice(0, 15)),
  routeRationale: z.string().min(1).transform(clip(1800)),
  challenges: z
    .array(z.string().transform(clip(360)))
    .default([])
    .transform((arr) => arr.slice(0, 8)),
});

/**
 * Stage 3: Design the overall trip (overnight bases, night allocations, route rationale).
 */
export async function designRoute(
  profile: TripProfile,
  dossier: ResearchDossier,
  signal?: AbortSignal,
  engine?: LiveAiEngine,
  context: { journeyTimes?: JourneyTime[]; previous?: ProposedRoute; feedback?: string[]; model?: string; history?: { role: "user" | "assistant"; content: string }[] } = {},
): Promise<{ route: ProposedRoute; usage: LlmUsage; reply: string; requestUser: string; sentUser: string }> {
  const nights = Math.max(0, profile.request.days - 1);
  const destinations = dossier.candidates.filter((c) => c.kind === "destination");
  const budget = intercityBudgetMin(profile.request);
  const dayTrip = maxDayTripMin(profile.request.pace);

  const requestUser = JSON.stringify({
    profile: {
          countries: profile.request.countries,
          days: profile.request.days,
          nights,
          startDate: profile.request.startDate,
          pace: profile.request.pace,
          mode: profile.request.mode,
          stayStyle: profile.request.stayStyle,
          firstVisit: profile.request.firstVisit,
          arrival: profile.request.arrival?.slug ?? null,
          departure: profile.request.departure?.slug ?? null,
          arrivalHour: profile.request.arrivalHour,
          interests: profile.request.interests,
          exclusions: profile.explicitExclusions,
          walkingTolerance: profile.request.walkingTolerance,
          instructions: profile.instructions,
          summary: profile.summary,
        },
        destinations: destinations.map((d) => {
          const mainExcursions = dossier.candidates
            .filter((c) => c.parentSlug === d.slug && c.priority === 1 && (c.overnight || parseFloat(c.durationHours) >= 5))
            .map((c) => ({ name: c.name, hours: c.durationHours, ...(c.overnight ? { overnight: true } : {}) }));
          return {
            slug: d.slug,
            name: d.name,
            region: d.region,
            country: d.countryCode,
            airport: d.airport,
            ...(mainExcursions.length ? { mainExcursions } : {}),
            summary: d.summary,
          };
        }),
        briefs: dossier.briefs.map((b) => ({
          country: b.countryCode,
          recommended: b.recommendedSlugs.slice(0, 12),
          skipUnlessInterested: b.skipUnlessInterested.slice(0, 8),
          findings: b.findings.slice(0, 5),
        })),
        ...(context.journeyTimes?.length ? { journeyTimes: context.journeyTimes } : {}),
        ...(context.feedback?.length && context.previous && !context.history?.length
          ? { previousRoute: context.previous.bases.map((b) => ({ baseSlug: b.baseSlug, nights: b.nights })), routeFeedback: context.feedback }
          : {}),
      });

  const res = await completeJson(
    {
      system: [
        "You are Stage 3 of ATLAS's travel planner: an experienced travel consultant designing the overall route and overnight bases.",
        "Use ONLY baseSlug values from the provided destinations list.",
        `The trip is ${profile.request.days} days (${nights} overnight stays). Total nights across bases must equal ${nights} (or 0 for a 1-day trip).`,
        "For a first-time visit (firstVisit: true), design a proven, well-optimized classic route that covers as many of the destination's most iconic regions and famous highlights as comfortably fit the trip length and pace.",
        "Prefer fewer, well-placed bases over constant hotel changes. Treat `briefs` as helpful editorial context, not a restriction — choose any fitting baseSlug from `destinations`.",
        `\`journeyTimes\` gives door-to-door minutes between candidate bases and the arrival/departure points (basis "live" is the real timetable; "estimate" is ATLAS's model; pairs not listed are unknown). Use them: as a guide, about ${budget} minutes of total intercity travel (arrival to the first base, every base change, last base to departure) suits this trip's length and pace. Going over is fine when it buys a signature region a first-time visitor would expect; avoid long detours that add little.`,
        "The arrival city and departure city are fixed. Choose the overnight order that fits those two cities and the trip length. When no arrival time is given, the first night is in the arrival city and onward travel starts the next morning. The last night may be the departure city or somewhere else. A north-to-south route, an east-to-west route, or a last stop in the departure city are all fine when they make the trip work. Do not change hotels for a place within about " + dayTrip + " minutes of another base — make it a day trip instead. If you leave out a famous region because of the travel it costs, say so in `challenges`.",
        "Each destination's `airport` is the airport with scheduled flights a traveller would use (from OurAirports); 'none within reach' means it can only be reached overland. Long hops between places without nearby airports are long overland journeys, so factor that into the order.",
        "`mainExcursions` take most of a day. A base you choose mainly for one needs a free day there: with long journeys both in and out, that means at least two nights. An excursion marked `overnight` (e.g. a cruise with cabins) is done from the arrival afternoon to the next morning, so one night is enough.",
        "If `routeFeedback` is present, it lists problems ATLAS measured in `previousRoute`; return an improved route that fixes them while keeping the trip's best highlights.",
        "Challenge unrealistic routes in `challenges` if the traveller asked for too much.",
        "Never fabricate opening hours, prices or transport schedules.",
        "Return JSON: { bases: [{ baseSlug, nights, regionName, why }], excluded: [{ slugOrName, reason }], routeRationale, challenges: string[] }.",
      ].join(" "),
      user: context.history?.length
        ? JSON.stringify({
            instruction: "Revise the previous route using this feedback. Return the same JSON shape.",
            routeFeedback: context.feedback ?? [],
          })
        : requestUser,
      maxTokens: 3000,
      timeoutMs: 45_000,
      engine,
      model: context.model,
      effort: "medium",
      signal,
      history: context.history,
    },
    (raw) => routeSchema.parse(raw),
  );

  const sentUser = context.history?.length
    ? JSON.stringify({
        instruction: "Revise the previous route using this feedback. Return the same JSON shape.",
        routeFeedback: context.feedback ?? [],
      })
    : requestUser;
  return { route: res.data, usage: res.usage, reply: res.reply, requestUser, sentUser };
}
