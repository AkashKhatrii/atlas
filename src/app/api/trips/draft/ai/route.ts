import { activeLiveEngine, AiPlannerError, availableLiveEngines, resolveLiveEngine } from "@/features/ai/llm";
import { isPlanningProvider, resolvePlanningModel } from "@/features/ai/planning-models";
import { runAiTripPlanner } from "@/features/ai/planner/orchestrator";
import { listCountries, listPlaces } from "@/features/destinations/catalog";
import { ApiError, parseBody } from "@/lib/api/http";
import { draftRequestSchema } from "@/lib/validation/api";

/** Returns which AI providers (DeepSeek, Claude) are configured on this server (never exposes keys). */
export async function GET() {
  const active = activeLiveEngine();
  return Response.json({
    defaultEngine: active?.engine === "anthropic" ? "anthropic" : "deepseek",
    providers: availableLiveEngines(),
  });
}

/**
 * Streams real backend stage progress (NDJSON) for AI-Powered Trip Planning.
 * Never saves a trip; the client saves only after receiving a valid `complete` event.
 */
export async function POST(request: Request) {
  let answers;
  try {
    answers = await parseBody(request, draftRequestSchema);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 400;
    const message = error instanceof Error ? error.message : "Invalid trip request.";
    return Response.json({ error: message }, { status });
  }

  if (answers.aiModel) {
    const active = resolveLiveEngine(answers.aiEngine);
    const engine = active?.engine ?? answers.aiEngine;
    if (!engine || !isPlanningProvider(engine) || !resolvePlanningModel(engine, answers.aiModel)) {
      return Response.json({ error: "That AI model is not available for the selected provider." }, { status: 400 });
    }
  }

  const countries = listCountries();
  const live = new Set(countries.filter((c) => c.status === "live").map((c) => c.code));
  const unknown = answers.countries.filter((c) => !live.has(c.toUpperCase()));
  if (unknown.length) {
    return Response.json({ error: `ATLAS doesn't cover ${unknown.join(", ")} yet.` }, { status: 400 });
  }
  const names = Object.fromEntries(countries.map((c) => [c.code, c.name]));
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          // Stream already closed by client abort.
        }
      };

      try {
        const planned = await runAiTripPlanner({
          input: answers,
          places: listPlaces(),
          countryNames: names,
          signal: request.signal,
          onProgress: (event) => send({ type: "progress", event }),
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
        const code = error instanceof AiPlannerError ? error.code : "provider";
        const message = error instanceof Error ? error.message : "AI trip planning failed.";
        send({ type: "error", code, error: message, fallbackAvailable: true });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
