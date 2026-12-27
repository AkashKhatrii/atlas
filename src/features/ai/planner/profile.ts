import "server-only";
import { z } from "zod";
import { parseInstructions } from "@/features/itineraries/timeline";
import { interpretRequest } from "@/features/planning/interpret";
import type { Place } from "@/types/domain";
import { completeJson, type LiveAiEngine, type LlmUsage } from "../llm";
import type { AiPlanInput, TripProfile } from "./types";

const clip = (max: number) => (s: string) => s.slice(0, max);

const intentSchema = z.object({
  summary: z.string().min(1).transform(clip(500)),
  extractedPreferences: z
    .array(z.string().transform(clip(120)))
    .default([])
    .transform((arr) => arr.slice(0, 12)),
  explicitExclusions: z
    .array(z.string().transform(clip(80)))
    .default([])
    .transform((arr) => arr.slice(0, 12)),
  avoidReligious: z.boolean().optional(),
  minimalWalking: z.boolean().optional(),
  paceOverride: z.enum(["relaxed", "balanced", "packed"]).optional(),
});

/**
 * Stage 1: Understand traveller intent.
 * Combines structured questionnaire answers with natural-language instructions.
 */
export async function buildTripProfile(
  input: AiPlanInput,
  places: Place[],
  signal?: AbortSignal,
  engine?: LiveAiEngine,
  model?: string,
): Promise<{ profile: TripProfile; usage: LlmUsage }> {
  const instructions = (input.instructions ?? "").trim();
  const parsed = parseInstructions([instructions]);

  let extractedPreferences: string[] = [...parsed.applied];
  let explicitExclusions: string[] = [...(input.exclusions ?? [])];
  let avoidReligious = Boolean(parsed.avoidReligious || input.exclusions?.includes("religious"));
  let minimalWalking = Boolean(parsed.minimalWalking || input.walkingTolerance === "low");
  let pace = input.pace;
  let summary = `${input.days}-day ${input.pace} trip for ${input.travelers} traveller${input.travelers === 1 ? "" : "s"}`;
  let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };

  if (instructions.length >= 8) {
    const res = await completeJson(
      {
        system: [
          "You are Stage 1 of ATLAS's travel planner: extract explicit traveller preferences and hard exclusions from free-text instructions.",
          "Never assume preferences from nationality, religion or personal traits. Only extract what the traveller explicitly stated.",
          "Return JSON: { summary, extractedPreferences: string[], explicitExclusions: string[], avoidReligious?: boolean, minimalWalking?: boolean, paceOverride?: 'relaxed'|'balanced'|'packed' }.",
        ].join(" "),
        user: JSON.stringify({
          countries: input.countries,
          days: input.days,
          travelers: input.travelers,
          pace: input.pace,
          interests: input.interests,
          exclusions: input.exclusions ?? [],
          walkingTolerance: input.walkingTolerance ?? "moderate",
          instructions,
        }),
        maxTokens: 1024,
        timeoutMs: 25_000,
        engine,
        model,
        effort: "low",
        signal,
      },
      (raw) => intentSchema.parse(raw),
    );
    usage = res.usage;
    summary = res.data.summary;
    extractedPreferences = [...new Set([...extractedPreferences, ...res.data.extractedPreferences])];
    explicitExclusions = [...new Set([...explicitExclusions, ...res.data.explicitExclusions])];
    if (res.data.avoidReligious) avoidReligious = true;
    if (res.data.minimalWalking) minimalWalking = true;
    if (res.data.paceOverride) pace = res.data.paceOverride;
  }

  const mergedExclusions = [...new Set([...(input.exclusions ?? []), ...(avoidReligious ? (["religious"] as const) : [])])];
  const interpreted = interpretRequest(
    {
      ...input,
      pace,
      exclusions: mergedExclusions,
      walkingTolerance: minimalWalking ? "low" : input.walkingTolerance,
    },
    places,
  );

  return {
    profile: {
      request: interpreted,
      instructions,
      extractedPreferences,
      explicitExclusions,
      summary,
    },
    usage,
  };
}
