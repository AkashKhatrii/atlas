import "server-only";
import { z } from "zod";
import { serverEnv } from "@/config/server-env";
import { AiPlannerError, completeJson, type LiveAiEngine, type LlmUsage } from "../llm";
import { bestPlanningModel, isPlanningProvider } from "../planning-models";
import type { TripRating } from "./quality-loop";

const clip = (max: number) => (s: string) => s.slice(0, max);

const ratingSchema = z.object({
  score: z.number().transform((n) => Math.max(0, Math.min(100, Math.round(n)))),
  reason: z
    .string()
    .min(1)
    .transform(clip(1200)),
  missing: z
    .array(z.string().transform(clip(240)))
    .default([])
    .transform((items) => items.filter(Boolean).slice(0, 8)),
  feedback: z.string().transform(clip(1200)).optional(),
  weakPart: z.enum(["route", "days"]),
}).transform((rating) => ({
  ...rating,
  feedback: rating.feedback?.trim() || rating.reason,
}));

export interface RatingInput {
  planner: LiveAiEngine;
  requestSummary: string;
  routeRationale: string;
  arrival?: string | null;
  departure?: string | null;
  journeys?: { day: number; from: string; to: string }[];
  days: { day: number; base: string; stops: string[] }[];
  checklistScore: number;
  issues: string[];
  signal?: AbortSignal;
}

export interface RatingResult {
  rating: TripRating;
  engine: LiveAiEngine;
  model: string;
  usage: LlmUsage;
}

/**
 * The other planning model rates fit, pace, and whether the days make sense.
 * Feasibility stays with ATLAS's checklist. A missing key or a failed call returns a skip reason.
 */
export function isRatingSkip(result: RatingResult | RatingSkip): result is RatingSkip {
  return "skipped" in result;
}

export function ratingEngineFor(planner: LiveAiEngine): LiveAiEngine | null {
  if (planner === "deepseek") return serverEnv.anthropicKey ? "anthropic" : null;
  if (planner === "anthropic") return serverEnv.deepseekKey ? "deepseek" : null;
  if (serverEnv.deepseekKey) return "deepseek";
  if (serverEnv.anthropicKey) return "anthropic";
  return null;
}

export interface RatingSkip {
  skipped: true;
  reason: string;
}

function skipReason(error: unknown): string {
  if (error instanceof AiPlannerError && error.code === "timeout") return "The checker timed out.";
  if (error instanceof AiPlannerError && error.code === "parse") return "The checker reply was cut off or could not be read.";
  if (error instanceof AiPlannerError && error.message) return error.message;
  return "The checker could not rate this attempt.";
}

export async function rateItinerary(input: RatingInput): Promise<RatingResult | RatingSkip> {
  const engine = ratingEngineFor(input.planner);
  if (!engine) return { skipped: true, reason: "The other planning model is not configured." };

  try {
    const res = await completeJson(
      {
        system: [
          "You rate a validated ATLAS itinerary. Another model planned it; you did not.",
          "Score fit to the traveller's request, pace, and whether the days make sense, from 0 to 100.",
          "Feasibility, opening hours, and travel times were already checked. Do not rescore those rules.",
          "Check the skeleton: Day 1 must start from the arrival city, and the last day must reach the departure city. Name any day that ignores those journeys or describes a start the journey does not support.",
          "Name the weak part as route when the bases, order, nights, arrival, or departure are the problem, otherwise days.",
          "Explain why you gave that score, list what the trip is missing, and write feedback the planner can use on the next attempt.",
          "Return JSON: { score: number, reason: string, missing: string[], feedback: string, weakPart: \"route\" | \"days\" }.",
        ].join(" "),
        user: JSON.stringify({
          request: input.requestSummary,
          routeRationale: input.routeRationale,
          arrival: input.arrival ?? null,
          departure: input.departure ?? null,
          journeys: input.journeys ?? [],
          days: input.days,
          checklistScore: input.checklistScore,
          remainingIssues: input.issues.slice(0, 8),
        }),
        // Claude thinking counts against this cap. The notes need room after that.
        maxTokens: 4000,
        timeoutMs: 25_000,
        engine,
        model: isPlanningProvider(engine) ? bestPlanningModel(engine) : undefined,
        effort: "low",
        signal: input.signal,
      },
      (raw) => ratingSchema.parse(raw),
    );
    return { rating: res.data, engine: res.engine, model: res.model, usage: res.usage };
  } catch (error) {
    if (error instanceof AiPlannerError && error.code === "aborted") throw error;
    return { skipped: true, reason: skipReason(error) };
  }
}

