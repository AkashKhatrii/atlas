import { activeLiveEngine, AiPlannerError, availableLiveEngines, resolveLiveEngine } from "@/features/ai/llm";
import { isPlanningProvider, resolvePlanningModel } from "@/features/ai/planning-models";
import { runAiTripPlanner } from "@/features/ai/planner/orchestrator";
import { listCountries, listPlaces } from "@/features/destinations/catalog";
import { ApiError, parseBody } from "@/lib/api/http";
import { logRequest, requestIdFor, runWithRequest, withRequestId } from "@/lib/api/observe";
import { draftRequestSchema } from "@/lib/validation/api";

/** Returns which AI providers (DeepSeek, Claude) are configured on this server (never exposes keys). */
export async function GET() {
  const active = activeLiveEngine();
  return Response.json({
    defaultEngine: active?.engine === "anthropic" ? "anthropic" : "deepseek",
    providers: availableLiveEngines(),
  });
}

/** Vercel stops the function here; Hobby plans cannot go higher. */
export const maxDuration = 300;
const PLAN_DEADLINE_MS = (maxDuration - 15) * 1000;
const HEARTBEAT_MS = 15_000;

/**
 * Streams real backend stage progress (NDJSON) for AI-Powered Trip Planning.
 * Never saves a trip; the client saves only after receiving a valid `complete` event.
 */
export async function POST(request: Request) {
  const requestId = requestIdFor(request);
  return runWithRequest(requestId, () => planTrip(request, requestId));
}

async function planTrip(request: Request, requestId: string) {
  const started = performance.now();
  const path = new URL(request.url).pathname;
  const reject = (status: number, error: string) => {
    logRequest({ requestId, method: "POST", path, status, ms: performance.now() - started, error });
    return withRequestId(Response.json({ error, requestId }, { status }), requestId);
  };

  let answers;
  try {
    answers = await parseBody(request, draftRequestSchema);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 400;
    return reject(status, error instanceof Error ? error.message : "Invalid trip request.");
  }

  if (answers.aiModel) {
    const active = resolveLiveEngine(answers.aiEngine);
    const engine = active?.engine ?? answers.aiEngine;
    if (!engine || !isPlanningProvider(engine) || !resolvePlanningModel(engine, answers.aiModel)) {
      return reject(400, "That AI model is not available for the selected provider.");
    }
  }

  const countries = listCountries();
  const live = new Set(countries.filter((c) => c.status === "live").map((c) => c.code));
  const unknown = answers.countries.filter((c) => !live.has(c.toUpperCase()));
  if (unknown.length) return reject(400, `ATLAS doesn't cover ${unknown.join(", ")} yet.`);
  const names = Object.fromEntries(countries.map((c) => [c.code, c.name]));
  const encoder = new TextEncoder();
  const deadline = AbortSignal.timeout(PLAN_DEADLINE_MS);
  const signal = AbortSignal.any([request.signal, deadline]);
  const context = {
    engine: answers.aiEngine ?? null,
    model: answers.aiModel ?? null,
    countries: answers.countries,
    days: answers.days,
  };

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          // Stream already closed by client abort.
        }
      };
      let stage: string | null = null;
      let outcome = "ok";
      let failure: string | undefined;
      send({ type: "meta", requestId, deadlineMs: PLAN_DEADLINE_MS });
      const heartbeat = setInterval(
        () => send({ type: "heartbeat", elapsedMs: Math.round(performance.now() - started), stage }),
        HEARTBEAT_MS,
      );

      try {
        const planned = await runAiTripPlanner({
          input: answers,
          places: listPlaces(),
          countryNames: names,
          signal,
          onProgress: (event) => {
            stage = event.stage;
            send({ type: "progress", event });
          },
        });
        send({
          type: "complete",
          result: {
            trip: planned.trip,
            warnings: planned.warnings,
            assumptions: planned.assumptions,
            quality: {
              score: planned.quality.score,
              emptyDays: planned.quality.emptyDays,
              stayChanges: planned.quality.stayChanges,
              totalTravelMin: planned.quality.totalTravelMin,
            },
          },
        });
      } catch (error) {
        let code: string = error instanceof AiPlannerError ? error.code : "provider";
        let message = error instanceof Error ? error.message : "AI trip planning failed.";
        if (deadline.aborted) {
          code = "time_limit";
          message = `AI planning ran past the ${Math.round(PLAN_DEADLINE_MS / 60_000)}-minute limit for one request on this hosting plan. Try fewer days or countries, a faster model, or Standard Planning.`;
          outcome = "time_limit";
        } else if (request.signal.aborted) {
          outcome = "client_disconnected";
        } else {
          outcome = "error";
        }
        failure = message;
        send({ type: "error", code, error: message, requestId, stage, fallbackAvailable: true });
      } finally {
        clearInterval(heartbeat);
        logRequest({
          requestId,
          method: "POST",
          path,
          status: 200,
          ms: performance.now() - started,
          outcome,
          stage,
          error: failure,
          ...context,
        });
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
  });

  return withRequestId(
    new Response(stream, {
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-store",
      },
    }),
    requestId,
  );
}
