import "server-only";
import type { AiPlanMeta } from "@/features/itineraries/types";
import type { Place } from "@/types/domain";
import { activeLiveEngine, addUsage, AiPlannerError, type LlmUsage } from "../llm";
import { buildDayPlans } from "./days";
import { buildTripProfile } from "./profile";
import { researchTrip } from "./research";
import { reviewItinerary } from "./review";
import { designRoute } from "./route";
import { AI_STAGE_LABELS, type AiPlanInput, type AiPlanResult, type AiProgressEvent, type AiStage } from "./types";
import { validateProposedItinerary } from "./validate";

const MAX_REFINEMENT_PASSES = 2;

/**
 * Coordinates the 6-stage AI-Powered Trip Planning workflow:
 * 1. Understand traveller intent
 * 2. Research destinations & experiences
 * 3. Design overall trip & overnight bases
 * 4. Build day-by-day itinerary
 * 5. Validate deterministically with ATLAS services (with bounded refinement loop)
 * 6. AI quality review & trade-offs
 */
export async function runAiTripPlanner(args: {
  input: AiPlanInput;
  places: Place[];
  countryNames: Record<string, string>;
  onProgress?: (event: AiProgressEvent) => void;
  signal?: AbortSignal;
}): Promise<AiPlanResult> {
  const { input, places, countryNames, onProgress, signal } = args;
  const active = activeLiveEngine();
  if (!active) {
    throw new AiPlannerError(
      "unavailable",
      "No AI provider key is configured on this server. Set ANTHROPIC_API_KEY, OPENAI_API_KEY or DEEPSEEK_API_KEY, or switch to Standard Planning.",
    );
  }

  const emit = (stage: AiStage, status: "running" | "done", detail?: string) => {
    onProgress?.({ stage, status, label: AI_STAGE_LABELS[stage], detail });
  };

  let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };

  // Stage 1: Understand traveller intent
  emit("intent", "running");
  const { profile, usage: u1 } = await buildTripProfile(input, places, signal);
  usage = addUsage(usage, u1);
  emit("intent", "done", profile.summary);

  // Stage 2: Research destinations and experiences
  emit("research", "running");
  const dossier = await researchTrip(profile, places);
  emit(
    "research",
    "done",
    `${dossier.candidates.length} places & ${dossier.sources.length} sources${dossier.cached ? " (cached)" : ""}`,
  );

  // Stage 3: Design overall trip
  emit("route", "running");
  const { route, usage: u3 } = await designRoute(profile, dossier, signal);
  usage = addUsage(usage, u3);
  emit("route", "done", `${route.bases.length} overnight base${route.bases.length === 1 ? "" : "s"}`);

  // Stage 4: Build day-by-day itinerary
  emit("days", "running");
  const drafted = await buildDayPlans(profile, dossier, route, undefined, signal);
  let days = drafted.days;
  usage = addUsage(usage, drafted.usage);
  emit("days", "done", `${days.length} days drafted`);

  // Stage 5: Validate deterministically with bounded refinement loop
  emit("validate", "running");
  let validated = validateProposedItinerary({ proposedDays: days, route, profile, places, countryNames });

  for (let pass = 0; pass < MAX_REFINEMENT_PASSES; pass++) {
    const critical = validated.issues.filter((i) => i.severity === "critical");
    if (critical.length === 0) break;
    emit("validate", "running", `Refining ${critical.length} scheduling issue${critical.length === 1 ? "" : "s"} (pass ${pass + 1})`);
    const revised = await buildDayPlans(profile, dossier, route, { previous: days, issues: critical }, signal);
    usage = addUsage(usage, revised.usage);
    days = revised.days;
    validated = validateProposedItinerary({ proposedDays: days, route, profile, places, countryNames });
  }
  emit("validate", "done", `Score ${validated.quality.score}/100`);

  // Stage 6: AI quality review
  emit("review", "running");
  const review = await reviewItinerary({
    profile,
    route,
    days,
    quality: validated.quality,
    issues: validated.issues,
    signal,
  });
  usage = addUsage(usage, review.usage);
  emit("review", "done");

  const aiPlan: AiPlanMeta = {
    summary: review.summary,
    routeRationale: route.routeRationale,
    tradeOffs: review.tradeOffs,
    sources: dossier.sources,
    engine: active.engine,
    model: active.model,
    usage,
  };

  const finalTrip = { ...validated.trip, aiPlan };

  return {
    trip: finalTrip,
    warnings: validated.quality.warnings,
    assumptions: profile.request.assumptions,
    quality: validated.quality,
    aiPlan,
    usage,
  };
}
