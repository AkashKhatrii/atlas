import "server-only";
import { z } from "zod";
import type { QualityReport } from "@/features/planning/types";
import { completeJson, type LlmUsage } from "../llm";
import type { ProposedDay, ProposedRoute, TripProfile, ValidationIssue } from "./types";

const clip = (max: number) => (s: string) => s.slice(0, max);

const reviewSchema = z.object({
  summary: z.string().min(1).transform(clip(1500)),
  tradeOffs: z
    .array(z.string().transform(clip(360)))
    .default([])
    .transform((arr) => arr.slice(0, 8)),
});

/**
 * Stage 6: AI quality review.
 * Evaluates the validated itinerary and writes a concise summary & trade-offs
 * incorporating deterministic validation results.
 */
export async function reviewItinerary(args: {
  profile: TripProfile;
  route: ProposedRoute;
  days: ProposedDay[];
  quality: QualityReport;
  issues: ValidationIssue[];
  signal?: AbortSignal;
}): Promise<{ summary: string; tradeOffs: string[]; usage: LlmUsage }> {
  const { profile, route, days, quality, issues, signal } = args;
  const res = await completeJson(
    {
      system: [
        "You are Stage 6 of ATLAS's travel planner: write a concise, honest consultant review of the validated itinerary.",
        "Acknowledge any remaining validation warnings or trade-offs plainly. Never hide feasibility problems.",
        "Return JSON: { summary: string, tradeOffs: string[] }.",
      ].join(" "),
      user: JSON.stringify({
        goal: profile.summary,
        routeRationale: route.routeRationale,
        challenges: route.challenges,
        days: days.map((d) => ({ day: d.dayIndex + 1, base: d.baseSlug, stops: d.stops.map((s) => s.slug) })),
        deterministicScore: quality.score,
        warnings: quality.warnings.slice(0, 8),
        remainingIssues: issues.map((i) => i.message).slice(0, 6),
      }),
      maxTokens: 1500,
      timeoutMs: 25_000,
      signal,
    },
    (raw) => reviewSchema.parse(raw),
  );

  return {
    summary: res.data.summary,
    tradeOffs: [...route.challenges, ...res.data.tradeOffs].slice(0, 6),
    usage: res.usage,
  };
}
