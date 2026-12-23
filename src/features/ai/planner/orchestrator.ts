import "server-only";
import type { AiPlanMeta } from "@/features/itineraries/types";
import { createTravelLookup } from "@/features/planning/travel";
import type { Place } from "@/types/domain";
import { activeLiveEngine, addUsage, AiPlannerError, type LlmUsage } from "../llm";
import { buildDayPlans } from "./days";
import { buildTripProfile } from "./profile";
import { buildRationale, sanitizeSummary } from "./rationale";
import { planSkeleton, repairProposedDays } from "./repair";
import { researchTrip } from "./research";
import { reviewItinerary } from "./review";
import { designRoute } from "./route";
import { AI_STAGE_LABELS, type AiPlanInput, type AiPlanResult, type AiProgressEvent, type AiStage, type ProposedDay } from "./types";
import { validateProposedItinerary } from "./validate";

const MAX_REFINEMENT_PASSES = 2;

/**
 * Coordinates the AI-Powered Trip Planning workflow. The AI proposes; ATLAS's deterministic services
 * decide transport, timing and feasibility:
 * 1. Understand traveller intent
 * 2. Research destinations & experiences
 * 3. Design overall trip & overnight bases
 * 4. Build day-by-day itinerary inside ATLAS's fixed day skeleton (nights, transfers, journey estimates)
 * 5. Repair deterministically, validate with the shared validator, and refine (bounded) while critical
 *    or high issues remain
 * 6. AI quality review; the rationale and status come from validated data, not from the AI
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
  const travel = createTravelLookup();

  emit("intent", "running");
  const { profile, usage: u1 } = await buildTripProfile(input, places, signal);
  usage = addUsage(usage, u1);
  emit("intent", "done", profile.summary);

  emit("research", "running");
  const dossier = await researchTrip(profile, places);
  emit("research", "done", `${dossier.candidates.length} places & ${dossier.sources.length} sources${dossier.cached ? " (cached)" : ""}`);

  emit("route", "running");
  const { route, usage: u3 } = await designRoute(profile, dossier, signal);
  usage = addUsage(usage, u3);
  emit("route", "done", `${route.bases.length} overnight base${route.bases.length === 1 ? "" : "s"}`);
  const skeleton = planSkeleton(route, profile.request, places, travel);

  emit("days", "running");
  const drafted = await buildDayPlans(profile, dossier, route, undefined, signal, skeleton);
  usage = addUsage(usage, drafted.usage);
  emit("days", "done", `${drafted.days.length} days drafted`);

  emit("validate", "running");
  const check = (proposed: ProposedDay[]) => {
    const repaired = repairProposedDays({
      proposedDays: proposed,
      route,
      request: profile.request,
      instructions: profile.instructions,
      exclusions: profile.explicitExclusions,
      places,
      travel,
    });
    const validated = validateProposedItinerary({ proposedDays: repaired.days, route, profile, places, countryNames, travel, priorIssues: repaired.issues });
    return { repaired, validated };
  };
  let best = check(drafted.days);

  for (let pass = 0; pass < MAX_REFINEMENT_PASSES; pass++) {
    const blocking = best.validated.issues.filter((i) => i.severity === "critical" || i.severity === "high");
    if (blocking.length === 0) break;
    emit("validate", "running", `Refining ${blocking.length} issue${blocking.length === 1 ? "" : "s"} (pass ${pass + 1})`);
    const revised = await buildDayPlans(profile, dossier, route, { previous: best.repaired.days, issues: blocking }, signal, skeleton);
    usage = addUsage(usage, revised.usage);
    const next = check(revised.days);
    // A refinement only replaces the plan when it validates at least as well.
    if (next.validated.quality.score >= best.validated.quality.score) best = next;
  }
  const { repaired, validated } = best;
  emit("validate", "done", `${validated.quality.status === "ready" ? "Ready" : validated.quality.status.replace(/-/g, " ")} · ${validated.quality.score}/100`);

  emit("review", "running");
  const review = await reviewItinerary({
    profile,
    route,
    days: repaired.days,
    quality: validated.quality,
    issues: validated.issues,
    signal,
  });
  usage = addUsage(usage, review.usage);
  emit("review", "done");

  const rationale = buildRationale({
    dayPlans: validated.dayPlans,
    skeleton,
    issues: validated.issues,
    profile,
    places,
    tradeOffs: review.tradeOffs,
    changes: repaired.changes,
    startDate: profile.request.startDate,
  });
  const aiPlan: AiPlanMeta = {
    summary: sanitizeSummary(review.summary, validated.quality.status, validated.issues),
    routeRationale: route.routeRationale,
    tradeOffs: review.tradeOffs,
    sources: dossier.sources,
    engine: active.engine,
    model: active.model,
    usage,
    rationale,
  };

  return {
    trip: { ...validated.trip, aiPlan },
    warnings: validated.quality.warnings,
    assumptions: profile.request.assumptions,
    quality: validated.quality,
    aiPlan,
    usage,
  };
}
