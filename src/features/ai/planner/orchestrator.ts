import "server-only";
import type { AiPlanMeta } from "@/features/itineraries/types";
import { gatewayFor, type Gateway } from "@/features/planning/gateways";
import { assessRoute, journeyMatrix, type RouteAssessment } from "@/features/planning/route-quality";
import { createTravelLookup } from "@/features/planning/travel";
import type { InterpretedRequest, TravelEstimate } from "@/features/planning/types";
import type { Place } from "@/types/domain";
import { addUsage, AiPlannerError, resolveLiveEngine, type LlmUsage } from "../llm";
import { isPlanningProvider, lightPlanningModel, resolvePlanningModel } from "../planning-models";
import { buildDayPlans } from "./days";
import { prefetchLiveTravel } from "./live-travel";
import { buildTripProfile } from "./profile";
import { MAX_PLAN_ATTEMPTS, attemptClears, betterAttempt, retryTarget, type AttemptLogEntry, type RatedAttempt, type TripRating } from "./quality-loop";
import { isRatingSkip, rateItinerary, type RatingResult } from "./rate";
import { buildRationale, sanitizeSummary } from "./rationale";
import { keepArrivalNight, nightsFromRoute, planSkeleton, repairProposedDays, type SkeletonDay } from "./repair";
import { researchTrip } from "./research";
import { reviewItinerary } from "./review";
import { designRoute } from "./route";
import { AI_STAGE_LABELS, type AiPlanInput, type AiPlanResult, type AiProgressEvent, type AiStage, type ProposedDay, type ProposedRoute } from "./types";
import { validateProposedItinerary } from "./validate";

const MAX_REFINEMENT_PASSES = 2;
/** Candidate bases whose journey times the route stage sees (plus arrival and departure). */
const ROUTE_MATRIX_BASES = 6;
/** Base-to-sight journeys looked up live per draft; the rest keep ATLAS's estimates. */
const MAX_LIVE_STOP_LOOKUPS = 16;
/** A route is sent back once only when it is clearly over its travel budget; slightly over is a trade-off. */
const ROUTE_REVISION_OVER_BUDGET = 1.3;
/**
 * No new revision, refinement or attempt starts after this. The request is cut at about 285 s,
 * so later calls would be billed and then thrown away; the best attempt so far is kept instead.
 */
const PLAN_TIME_BUDGET_MS = 170_000;

/**
 * Coordinates the AI-Powered Trip Planning workflow. The AI proposes; ATLAS's deterministic services
 * decide transport, timing and feasibility:
 * 1. Understand traveller intent
 * 2. Research destinations & experiences
 * 3. Design overall trip & overnight bases
 * 4. Build day-by-day itinerary inside ATLAS's fixed day skeleton (nights, transfers, journey estimates)
 * 5. Repair deterministically, validate with the shared validator, and refine (bounded) while critical
 *    or high issues remain
 * 6. The other model rates the trip. A miss retries the route or the days, up to 4 extra attempts,
 *    and the best attempt is kept
 * 7. AI quality review of the kept trip; the rationale and status come from validated data, not from the AI
 */
export async function runAiTripPlanner(args: {
  input: AiPlanInput;
  places: Place[];
  countryNames: Record<string, string>;
  onProgress?: (event: AiProgressEvent) => void;
  signal?: AbortSignal;
  budgetMs?: number;
}): Promise<AiPlanResult> {
  const { input, places, countryNames, onProgress, signal } = args;
  const active = resolveLiveEngine(input.aiEngine);
  if (!active) {
    const msg =
      input.aiEngine === "anthropic"
        ? "Claude is not configured on this server. Set ANTHROPIC_API_KEY, choose DeepSeek, or switch to Standard Planning."
        : input.aiEngine === "deepseek"
          ? "DeepSeek is not configured on this server. Set DEEPSEEK_API_KEY, choose Claude, or switch to Standard Planning."
          : "No AI provider key is configured on this server. Set ANTHROPIC_API_KEY, OPENAI_API_KEY or DEEPSEEK_API_KEY, or switch to Standard Planning.";
    throw new AiPlannerError("unavailable", msg);
  }
  const plannerEngine = active.engine;
  const plannerModel = isPlanningProvider(plannerEngine) ? resolvePlanningModel(plannerEngine, input.aiModel) : input.aiModel ? null : active.model;
  if (!plannerModel) throw new AiPlannerError("provider", "That AI model is not available for the selected provider.");
  // Reading instructions and writing the summary don't need the planning model's reasoning.
  const lightModel = isPlanningProvider(plannerEngine) ? lightPlanningModel(plannerEngine) : plannerModel;
  const startedAt = Date.now();
  const outOfTime = () => Date.now() - startedAt > (args.budgetMs ?? PLAN_TIME_BUDGET_MS);

  const emit = (stage: AiStage, status: "running" | "done", detail?: string, log?: string) => {
    onProgress?.({ stage, status, label: AI_STAGE_LABELS[stage], detail, log });
  };

  let usage: LlmUsage = { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
  // Live door-to-door times, where a provider answers, replace estimates for every planning decision.
  const liveTimes = new Map<string, TravelEstimate>();
  const travel = createTravelLookup(liveTimes);
  const bySlug = new Map(places.map((p) => [p.slug, p]));

  emit("intent", "running");
  const { profile, usage: u1 } = await buildTripProfile(input, places, signal, plannerEngine, lightModel);
  usage = addUsage(usage, u1);
  emit("intent", "done", profile.summary);

  emit("research", "running");
  const dossier = await researchTrip(profile, places);
  emit("research", "done", `${dossier.candidates.length} places & ${dossier.sources.length} sources${dossier.cached ? " (cached)" : ""}`);

  emit("route", "running");
  const asked = profile.request;
  const { request } = profile;
  const live = (pairs: (readonly [Place, Place])[], deadlineMs: number) =>
    prefetchLiveTravel(pairs, request.mode, liveTimes, { date: request.startDate, deadlineMs, signal });
  const ends = [request.arrival, request.departure].filter((p): p is Place => Boolean(p));
  const hubs = [
    ...new Map(
      [...ends, ...dossier.candidates.filter((c) => c.kind === "destination").slice(0, ROUTE_MATRIX_BASES).map((c) => bySlug.get(c.slug))]
        .filter((p): p is Place => Boolean(p))
        .map((p) => [p.slug, p]),
    ).values(),
  ];
  await live(hubs.flatMap((a, i) => hubs.slice(i + 1).map((b) => [a, b] as const)), 12_000);
  const journeyTimes = journeyMatrix(hubs, request, travel);

  const routeBases = (r: ProposedRoute) => nightsFromRoute(r, request.days, bySlug)?.map((slug) => bySlug.get(slug)!) ?? null;
  type Talk = { role: "user" | "assistant"; content: string }[];
  const anchorRoute = (r: ProposedRoute) =>
    keepArrivalNight(r, { days: request.days, arrivalHour: request.arrivalHour, arrivalSlug: profile.request.arrival?.slug ?? null });
  const assess = async (r: ProposedRoute) => {
    const bases = routeBases(r);
    if (!bases) return null;
    const sequence = [...ends.slice(0, 1), ...bases, ...ends.slice(1)];
    await live(sequence.slice(1).map((b, i) => [sequence[i], b] as const), 8_000);
    return assessRoute(bases, request, travel, places);
  };
  const first = await designRoute(profile, dossier, signal, plannerEngine, { journeyTimes, model: plannerModel });
  usage = addUsage(usage, first.usage);
  let route = anchorRoute(first.route);
  let routeTalk: Talk = [
    { role: "user", content: first.sentUser },
    { role: "assistant", content: first.reply },
  ];
  let routeQuality = await assess(route);
  const stranded = (q: RouteAssessment) => q.issues.filter((i) => i.code === "stranded-excursion").length;
  const needsRevision = (q: RouteAssessment) => q.betterOrder !== null || q.totalMin > q.budgetMin * ROUTE_REVISION_OVER_BUDGET || stranded(q) > 0;
  if (routeQuality && needsRevision(routeQuality) && !outOfTime()) {
    emit("route", "running", "Shortening the route");
    const retry = await designRoute(profile, dossier, signal, plannerEngine, {
      journeyTimes,
      previous: route,
      feedback: routeQuality.issues.map((i) => i.message),
      model: plannerModel,
      history: routeTalk,
    });
    usage = addUsage(usage, retry.usage);
    const revised = anchorRoute(retry.route);
    const retried = await assess(revised);
    // The revision is kept when it measurably travels less, or makes room for a stranded excursion without much more travel.
    const freesExcursion = retried && stranded(retried) < stranded(routeQuality) && retried.totalMin <= routeQuality.totalMin * 1.15;
    const travelsLess = retried && retried.totalMin < routeQuality.totalMin && stranded(retried) <= stranded(routeQuality);
    if (retried && (travelsLess || freesExcursion)) {
      route = revised;
      routeQuality = retried;
      routeTalk = [...routeTalk, { role: "user", content: retry.sentUser }, { role: "assistant", content: retry.reply }];
    }
  }
  const intercity = routeQuality && routeQuality.totalMin ? ` · about ${Math.round(routeQuality.totalMin / 30) / 2} h intercity travel` : "";
  emit("route", "done", `${route.bases.length} overnight base${route.bases.length === 1 ? "" : "s"}${intercity}`);
  profile.request = withRouteGateways(profile.request, routeBases(route), places);
  let skeleton = planSkeleton(route, profile.request, places, travel);

  const stopPairs = (days: ProposedDay[]) =>
    days.flatMap((d) => {
      const base = bySlug.get(d.baseSlug);
      return base ? d.stops.map((s) => bySlug.get(s.slug)).filter((p): p is Place => Boolean(p && p.kind === "attraction")).map((p) => [base, p] as const) : [];
    });

  const buildCheckedDays = async (
    currentRoute: ProposedRoute,
    currentSkeleton: SkeletonDay[],
    revision?: { previous: ProposedDay[]; issues: ReturnType<typeof validateProposedItinerary>["issues"]; ratingReason?: string; missing?: string[]; feedback?: string },
    history?: Talk,
  ) => {
    emit("days", "running", revision?.ratingReason ? "Rebuilding the days" : undefined);
    let dayTalk: Talk = history ? [...history] : [];
    const drafted = await buildDayPlans(profile, dossier, currentRoute, revision, signal, currentSkeleton, plannerEngine, plannerModel, dayTalk.length ? dayTalk : undefined);
    dayTalk = [...dayTalk, { role: "user", content: drafted.sentUser }, { role: "assistant", content: drafted.reply }];
    usage = addUsage(usage, drafted.usage);
    emit("days", "done", `${drafted.days.length} days drafted`);

    emit("validate", "running");
    await live(stopPairs(drafted.days).slice(0, MAX_LIVE_STOP_LOOKUPS), 10_000);
    const check = (proposed: ProposedDay[]) => {
      const repaired = repairProposedDays({
        proposedDays: proposed,
        route: currentRoute,
        request: profile.request,
        instructions: profile.instructions,
        exclusions: profile.explicitExclusions,
        places,
        travel,
      });
      const validated = validateProposedItinerary({
        proposedDays: repaired.days,
        route: currentRoute,
        profile,
        places,
        countryNames,
        travel,
        priorIssues: repaired.issues,
      });
      return { repaired, validated };
    };
    let checked = check(drafted.days);

    for (let pass = 0; pass < MAX_REFINEMENT_PASSES; pass++) {
      const blocking = checked.validated.issues.filter((i) => i.severity === "critical" || i.severity === "high");
      if (blocking.length === 0 || outOfTime()) break;
      emit("validate", "running", `Refining ${blocking.length} issue${blocking.length === 1 ? "" : "s"} (pass ${pass + 1})`);
      const revised = await buildDayPlans(profile, dossier, currentRoute, { previous: checked.repaired.days, issues: blocking }, signal, currentSkeleton, plannerEngine, plannerModel, dayTalk);
      dayTalk = [...dayTalk, { role: "user", content: revised.sentUser }, { role: "assistant", content: revised.reply }];
      usage = addUsage(usage, revised.usage);
      await live(stopPairs(revised.days).slice(0, MAX_LIVE_STOP_LOOKUPS), 8_000);
      const next = check(revised.days);
      // A refinement only replaces the plan when it validates at least as well.
      if (next.validated.quality.score >= checked.validated.quality.score) checked = next;
    }
    emit(
      "validate",
      "done",
      `${checked.validated.quality.status === "ready" ? "Ready" : checked.validated.quality.status.replace(/-/g, " ")} · ${checked.validated.quality.score}/100`,
    );
    return { ...checked, talk: dayTalk };
  };

  type KeptPlan = {
    route: ProposedRoute;
    skeleton: SkeletonDay[];
    repaired: Awaited<ReturnType<typeof buildCheckedDays>>["repaired"];
    validated: Awaited<ReturnType<typeof buildCheckedDays>>["validated"];
    rated: RatingResult | null;
    skipReason?: string;
    rank: RatedAttempt;
    assumptions: string[];
    attempt: number;
  };

  let bestPlan: KeptPlan | null = null;
  let latest: KeptPlan | null = null;
  let dayTalk: Talk = [];
  let attempts = 0;
  const log: AttemptLogEntry[] = [];

  while (attempts < MAX_PLAN_ATTEMPTS) {
    if (bestPlan && outOfTime()) {
      emit("rate", "done", `Keeping attempt ${bestPlan.attempt}: out of planning time`);
      break;
    }
    attempts += 1;
    try {
      if (attempts > 1 && latest) {
        const target = retryTarget(latest.validated.issues, latest.rated?.rating ?? null);
        const previousLog = log.at(-1);
        if (previousLog) previousLog.retry = target;
        const feedback = plannerFeedback(latest.validated.issues, latest.rated?.rating ?? null);
        emit(target === "route" ? "route" : "days", "running", `Attempt ${attempts}: retrying the ${target}`, `Attempt ${attempts}: retrying the ${target}. ${feedback.join(" ")}`);
        if (target === "route") {
          emit("route", "running", `Attempt ${attempts}: redesigning the route`);
          const redesigned = await designRoute(profile, dossier, signal, plannerEngine, {
            journeyTimes,
            previous: route,
            feedback: feedback.length ? feedback : ["The previous route did not clear the quality bar."],
            model: plannerModel,
            history: routeTalk,
          });
          usage = addUsage(usage, redesigned.usage);
          route = anchorRoute(redesigned.route);
          if (!routeBases(route)) throw new AiPlannerError("parse", "The redesigned route could not be placed on the trip days.");
          routeTalk = [...routeTalk, { role: "user", content: redesigned.sentUser }, { role: "assistant", content: redesigned.reply }];
          routeQuality = await assess(route);
          const retryTravel = routeQuality && routeQuality.totalMin ? ` · about ${Math.round(routeQuality.totalMin / 30) / 2} h intercity travel` : "";
          emit("route", "done", `${route.bases.length} overnight base${route.bases.length === 1 ? "" : "s"}${retryTravel}`);
          profile.request = withRouteGateways(asked, routeBases(route), places);
          skeleton = planSkeleton(route, profile.request, places, travel);
        }
        const dayRevision = {
          previous: latest.repaired.days,
          issues: latest.validated.issues.filter((i) => i.severity === "critical" || i.severity === "high" || i.severity === "medium"),
          ratingReason: latest.rated?.rating.reason,
          missing: latest.rated?.rating.missing ?? [],
          feedback: latest.rated?.rating.feedback,
        };
        const checked = await buildCheckedDays(route, skeleton, dayRevision, target === "route" ? undefined : dayTalk);
        dayTalk = checked.talk;
        latest = await rateBuilt(route, skeleton, checked, attempts);
      } else {
        const checked = await buildCheckedDays(route, skeleton);
        dayTalk = checked.talk;
        latest = await rateBuilt(route, skeleton, checked, attempts);
      }
    } catch (error) {
      if (error instanceof AiPlannerError && error.code === "aborted") throw error;
      if (!bestPlan) throw error;
      attempts -= 1;
      break;
    }

    if (!bestPlan || betterAttempt(bestPlan.rank, latest.rank)) bestPlan = latest;
    if (latest.rank.cleared) break;
  }

  if (!bestPlan) throw new AiPlannerError("provider", "AI trip planning failed.");
  for (const entry of log) entry.kept = entry.attempt === bestPlan.attempt;

  const { repaired, validated } = bestPlan;
  route = bestPlan.route;
  skeleton = bestPlan.skeleton;

  emit("review", "running");
  let review: { summary: string; tradeOffs: string[] };
  try {
    const reviewed = await reviewItinerary({
      profile,
      route,
      days: repaired.days,
      journeys: skeleton.flatMap((day) => (day.journey ? [{ day: day.dayIndex + 1, from: day.journey.from, to: day.journey.to }] : [])),
      quality: validated.quality,
      issues: validated.issues,
      signal,
      engine: plannerEngine,
      model: lightModel,
    });
    usage = addUsage(usage, reviewed.usage);
    review = reviewed;
  } catch (error) {
    if (error instanceof AiPlannerError && error.code === "aborted") throw error;
    // The itinerary is already planned. A review that cannot be read should not discard it.
    review = { summary: profile.summary, tradeOffs: [] };
  }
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
  const keptRating = bestPlan.rated;
  const aiPlan: AiPlanMeta = {
    summary: sanitizeSummary(review.summary, validated.quality.status, validated.issues),
    routeRationale: route.routeRationale,
    tradeOffs: review.tradeOffs,
    sources: dossier.sources,
    engine: plannerEngine,
    model: plannerModel,
    usage,
    rationale,
        rating: keptRating
      ? {
          score: keptRating.rating.score,
          reason: keptRating.rating.reason,
          missing: keptRating.rating.missing,
          feedback: keptRating.rating.feedback,
          weakPart: keptRating.rating.weakPart,
          engine: keptRating.engine,
          model: keptRating.model,
          attempts,
          skipped: false,
          log,
        }
      : { attempts, skipped: true, log },
  };

  return {
    trip: { ...validated.trip, aiPlan },
    warnings: validated.quality.warnings,
    assumptions: bestPlan.assumptions,
    quality: validated.quality,
    aiPlan,
    usage,
  };

  async function rateBuilt(
    currentRoute: ProposedRoute,
    currentSkeleton: SkeletonDay[],
    checked: Awaited<ReturnType<typeof buildCheckedDays>>,
    attempt: number,
  ): Promise<KeptPlan> {
    emit("rate", "running", `Attempt ${attempt} · checklist ${checked.validated.quality.score}/100`);
    const rated = await rateItinerary({
      planner: plannerEngine,
      requestSummary: profile.summary,
      routeRationale: currentRoute.routeRationale,
      arrival: profile.request.arrival?.slug ?? null,
      departure: profile.request.departure?.slug ?? null,
      journeys: currentSkeleton.flatMap((day) => (day.journey ? [{ day: day.dayIndex + 1, from: day.journey.from, to: day.journey.to }] : [])),
      days: checked.repaired.days.map((d) => ({ day: d.dayIndex + 1, base: d.baseSlug, stops: d.stops.map((s) => s.slug) })),
      checklistScore: checked.validated.quality.score,
      issues: checked.validated.issues.map((i) => i.message),
      signal,
    });
    const skipped = isRatingSkip(rated);
    if (!skipped) usage = addUsage(usage, rated.usage);
    const rating = skipped ? null : rated.rating;
    const skipReason = skipped ? rated.reason : undefined;
    const cleared = attemptClears(checked.validated.issues, rating);
    const entry: AttemptLogEntry = {
      attempt,
      checklistScore: checked.validated.quality.score,
      checklistStatus: checked.validated.quality.status,
      ratingSkipped: rating === null,
      missing: rating?.missing ?? [],
      kept: false,
      ...(rating
        ? { ratingScore: rating.score, reason: rating.reason, feedback: rating.feedback, weakPart: rating.weakPart }
        : { reason: skipReason }),
    };
    log.push(entry);
    const summary = rating
      ? `Attempt ${attempt} · checklist ${checked.validated.quality.score}/100 · rating ${rating.score}/100`
      : `Attempt ${attempt} · checklist ${checked.validated.quality.score}/100 · second rating skipped`;
    emit(
      "rate",
      "done",
      summary,
      [summary, rating?.reason ?? skipReason, rating?.missing?.length ? `Missing: ${rating.missing.join("; ")}` : "", rating?.feedback ? `Feedback: ${rating.feedback}` : ""].filter(Boolean).join("\n"),
    );
    return {
      route: currentRoute,
      skeleton: currentSkeleton,
      repaired: checked.repaired,
      validated: checked.validated,
      rated: skipped ? null : rated,
      skipReason,
      rank: { cleared, checklistScore: checked.validated.quality.score, ratingScore: rating?.score ?? null },
      assumptions: profile.request.assumptions,
      attempt,
    };
  }
}

function plannerFeedback(issues: { severity: string; message: string }[], rating: TripRating | null): string[] {
  return [
    ...issues.filter((issue) => issue.severity === "critical" || issue.severity === "high" || issue.severity === "medium").map((issue) => issue.message),
    ...(rating ? [rating.reason, ...(rating.missing ?? []), rating.feedback ?? ""] : []),
  ].filter(Boolean);
}

/**
 * Arrival and departure are chosen before the route. When both ends are already set, the request is
 * left unchanged. A still-missing gateway is filled from the first or last overnight base so the
 * first and last days can carry the airport transfer.
 */
export function withRouteGateways(request: InterpretedRequest, bases: Place[] | null, places: readonly Place[]): InterpretedRequest {
  if (!bases?.length || (request.arrival && request.departure)) return request;
  const describe = (g: Gateway, base: Place) =>
    g.place.slug === base.slug ? `${g.airport.name} (${g.airport.iata}), serving ${base.name}` : `${g.airport.name} (${g.airport.iata}) via ${g.place.name}`;
  const assumptions = request.assumptions.filter((a) => !a.startsWith("Arrival and departure cities were not given"));
  let { arrival, departure } = request;
  if (!arrival) {
    const g = gatewayFor(bases[0], places);
    if (g) {
      arrival = g.place;
      assumptions.push(`Arrival city was not given, so ATLAS assumes you fly into ${describe(g, bases[0])}.`);
    }
  }
  if (!departure) {
    const last = bases.at(-1)!;
    const g = gatewayFor(last, places);
    if (g) {
      departure = g.place;
      assumptions.push(`Departure city was not given, so ATLAS assumes you fly out of ${describe(g, last)}.`);
    } else {
      assumptions.push(`Departure city was not given, and ${last.name} has no airport with scheduled flights within reach, so the plan ends there.`);
    }
  }
  return { ...request, arrival, departure, assumptions };
}
