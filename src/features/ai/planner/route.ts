import "server-only";
import { z } from "zod";
import { completeJson, deepseekStageModel, type LlmUsage } from "../llm";
import type { ProposedRoute, ResearchDossier, TripProfile } from "./types";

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
): Promise<{ route: ProposedRoute; usage: LlmUsage }> {
  const nights = Math.max(0, profile.request.days - 1);
  const destinations = dossier.candidates.filter((c) => c.kind === "destination");

  const res = await completeJson(
    {
      system: [
        "You are Stage 3 of ATLAS's travel planner: an experienced travel consultant designing the overall route and overnight bases.",
        "Use ONLY baseSlug values from the provided destinations list.",
        `The trip is ${profile.request.days} days (${nights} overnight stays). Total nights across bases must equal ${nights} (or 0 for a 1-day trip).`,
        "Prefer fewer, well-placed bases over constant hotel changes. Challenge unrealistic routes in `challenges` if the traveller asked for too much.",
        "Never fabricate opening hours, prices or transport schedules.",
        "Return JSON: { bases: [{ baseSlug, nights, regionName, why }], excluded: [{ slugOrName, reason }], routeRationale, challenges: string[] }.",
      ].join(" "),
      user: JSON.stringify({
        profile: {
          countries: profile.request.countries,
          days: profile.request.days,
          nights,
          startDate: profile.request.startDate,
          pace: profile.request.pace,
          mode: profile.request.mode,
          stayStyle: profile.request.stayStyle,
          arrival: profile.request.arrival?.slug ?? null,
          departure: profile.request.departure?.slug ?? null,
          interests: profile.request.interests,
          exclusions: profile.explicitExclusions,
          walkingTolerance: profile.request.walkingTolerance,
          instructions: profile.instructions,
          summary: profile.summary,
        },
        destinations: destinations.map((d) => ({ slug: d.slug, name: d.name, region: d.region, country: d.countryCode, summary: d.summary })),
        briefs: dossier.briefs.map((b) => ({
          country: b.countryCode,
          recommended: b.recommendedSlugs.slice(0, 12),
          skipUnlessInterested: b.skipUnlessInterested.slice(0, 8),
          findings: b.findings.slice(0, 5),
        })),
      }),
      maxTokens: 3000,
      timeoutMs: 45_000,
      model: deepseekStageModel("route"),
      signal,
    },
    (raw) => routeSchema.parse(raw),
  );

  return { route: res.data, usage: res.usage };
}
