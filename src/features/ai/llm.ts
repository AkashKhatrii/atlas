import "server-only";
import { serverEnv } from "@/config/server-env";
import { currentRequestId, logLlmCall } from "@/lib/api/observe";
import { assistantEngine } from "./engine";
import { estimateCostUsd } from "./pricing";
import { bestPlanningModel, planningModelsFor, type PlanningModel } from "./planning-models";

export type LiveAiEngine = "anthropic" | "openai" | "deepseek";

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
}

export class AiPlannerError extends Error {
  readonly code: "unavailable" | "timeout" | "provider" | "parse" | "aborted";
  constructor(code: AiPlannerError["code"], message: string) {
    super(message);
    this.name = "AiPlannerError";
    this.code = code;
  }
}

export { estimateCostUsd };

function modelFor(engine: LiveAiEngine): string {
  return engine === "anthropic" ? serverEnv.anthropicModel : engine === "openai" ? serverEnv.openaiModel : serverEnv.deepseekModel;
}

function keyFor(engine: LiveAiEngine): string {
  return engine === "anthropic" ? serverEnv.anthropicKey : engine === "openai" ? serverEnv.openaiKey : serverEnv.deepseekKey;
}

export function activeLiveEngine(): { engine: LiveAiEngine; model: string } | null {
  const engine = assistantEngine();
  if (engine === "offline") return null;
  return { engine, model: modelFor(engine) };
}

/**
 * Resolves the live AI engine for a request. When `preferred` is given, that provider must have an API key
 * configured (returns `null` if not); otherwise falls back to the server's default active engine.
 */
export function resolveLiveEngine(preferred?: LiveAiEngine): { engine: LiveAiEngine; model: string } | null {
  if (preferred) return keyFor(preferred) ? { engine: preferred, model: modelFor(preferred) } : null;
  return activeLiveEngine();
}

/** Providers surfaced in the "Plan with AI" model picker, with configuration status (never keys). */
export function availableLiveEngines(): {
  engine: "deepseek" | "anthropic";
  label: string;
  model: string;
  models: PlanningModel[];
  configured: boolean;
}[] {
  return [
    {
      engine: "deepseek",
      label: "DeepSeek",
      model: bestPlanningModel("deepseek"),
      models: planningModelsFor("deepseek"),
      configured: Boolean(serverEnv.deepseekKey),
    },
    {
      engine: "anthropic",
      label: "Claude",
      model: bestPlanningModel("anthropic"),
      models: planningModelsFor("anthropic"),
      configured: Boolean(serverEnv.anthropicKey),
    },
  ];
}

/**
 * Optional model override for one planner stage. Only DeepSeek has per-stage overrides
 * (DEEPSEEK_ROUTE_MODEL, DEEPSEEK_DAYS_MODEL); other providers always use their single configured model.
 */
export function deepseekStageModel(stage: "route" | "days", engine?: LiveAiEngine): string | undefined {
  const effective = engine ?? assistantEngine();
  if (effective !== "deepseek") return undefined;
  const model = stage === "route" ? serverEnv.deepseekRouteModel : serverEnv.deepseekDaysModel;
  return model || undefined;
}

/** DeepSeek's reasoning model: no temperature control, reasoning tokens count against max_tokens. */
export function isDeepseekReasoner(model: string): boolean {
  return /reasoner/i.test(model);
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // Fall through to the shared parse error so the caller can retry.
      }
    }
    throw new AiPlannerError("parse", "The AI model returned a response that could not be parsed as JSON.");
  }
}

export interface JsonCompletionRequest {
  system: string;
  user: string;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Overrides the server's default provider for this call (e.g. "anthropic" or "deepseek"). */
  engine?: LiveAiEngine;
  /** Overrides the provider's configured model for this call (see `deepseekStageModel`). */
  model?: string;
  /** Earlier turns of this planning call. The current `user` message is sent after these. */
  history?: { role: "user" | "assistant"; content: string }[];
  /** Anthropic Sonnet 5.6 adaptive thinking effort ("low" saves tokens on simple stages; "medium" for route/days). */
  effort?: "low" | "medium" | "high";
}

export interface JsonCompletionResult<T> {
  data: T;
  engine: LiveAiEngine;
  model: string;
  reply: string;
  usage: LlmUsage;
}

/** Billing and key failures won't fix themselves on retry, so they are reported as "unavailable". */
export function providerHttpError(provider: string, status: number) {
  if (status === 402) {
    return new AiPlannerError("unavailable", `${provider} says the account is out of credit (HTTP 402). Top up the balance, choose another provider, or use Standard Planning.`);
  }
  if (status === 401 || status === 403) {
    return new AiPlannerError("unavailable", `${provider} rejected the API key (HTTP ${status}). Check the key set on the server.`);
  }
  return new AiPlannerError("provider", `${provider} returned HTTP ${status}.`);
}

type ProviderReply = { text: string; inputTokens: number; outputTokens: number; truncated: boolean };

/**
 * Output caps only bound what a reply may use; billing is for tokens actually generated. The floors
 * stop a long JSON answer (or the reasoning before it) from being cut off mid-object.
 */
function outputCap(engine: LiveAiEngine, model: string, requested = 2048) {
  if (engine === "deepseek" && isDeepseekReasoner(model)) return Math.max(requested, 32_000);
  // deepseek-chat accepts at most 8K output tokens.
  return Math.max(requested, engine === "deepseek" ? 8_192 : 8_000);
}

async function callProvider(engine: LiveAiEngine, model: string, req: JsonCompletionRequest): Promise<ProviderReply> {
  const t0 = performance.now();
  try {
    const out = await requestProvider(engine, model, req);
    logLlmCall({
      engine,
      model,
      ms: performance.now() - t0,
      ok: !out.truncated,
      inputTokens: out.inputTokens,
      outputTokens: out.outputTokens,
      costUsd: estimateCostUsd(engine, out.inputTokens, out.outputTokens),
      ...(out.truncated ? { truncated: true, error: "Reply hit the output limit" } : {}),
    });
    return out;
  } catch (error) {
    logLlmCall({ engine, model, ms: performance.now() - t0, ok: false, error: (error as Error).message });
    throw error;
  }
}

async function requestProvider(
  engine: LiveAiEngine,
  model: string,
  req: JsonCompletionRequest,
): Promise<ProviderReply> {
  // Reasoning models think before answering, so they need more output room and time.
  const reasoner = engine === "deepseek" && isDeepseekReasoner(model);
  const maxTokens = outputCap(engine, model, req.maxTokens);
  const timeout = AbortSignal.timeout(reasoner ? Math.max(req.timeoutMs ?? 45_000, 150_000) : (req.timeoutMs ?? 45_000));
  const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;

  try {
    if (engine === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": serverEnv.anthropicKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          // Ephemeral prompt caching on the system prompt cuts repeat/refinement input costs.
          system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
          ...(req.effort ? { output_config: { effort: req.effort } } : {}),
          messages: [...(req.history ?? []), { role: "user", content: req.user }],
        }),
        signal,
      });
      if (!res.ok) throw providerHttpError("Anthropic", res.status);
      const json = (await res.json()) as {
        content?: { type: string; text?: string }[];
        stop_reason?: string;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          cache_creation_input_tokens?: number;
          cache_read_input_tokens?: number;
        };
      };
      const text = (json.content ?? []).filter((b) => b.type === "text" && b.text).map((b) => b.text).join("\n");
      const u = json.usage;
      // Weight cached tokens at their Anthropic billing multipliers (0.1x read, 1.25x write) for cost tracking.
      const effectiveInput =
        (u?.input_tokens ?? 0) + Math.round((u?.cache_creation_input_tokens ?? 0) * 1.25 + (u?.cache_read_input_tokens ?? 0) * 0.1);
      return { text, inputTokens: effectiveInput, outputTokens: u?.output_tokens ?? 0, truncated: json.stop_reason === "max_tokens" };
    }

    const url = engine === "deepseek" ? `${serverEnv.deepseekBaseUrl}/chat/completions` : "https://api.openai.com/v1/chat/completions";
    const key = engine === "deepseek" ? serverEnv.deepseekKey : serverEnv.openaiKey;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        // The reasoner ignores sampling controls, so only send temperature to chat models.
        ...(reasoner ? {} : { temperature: 0.2 }),
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: req.system }, ...(req.history ?? []), { role: "user", content: req.user }],
      }),
      signal,
    });
    if (!res.ok) throw providerHttpError(engine === "deepseek" ? "DeepSeek" : "OpenAI", res.status);
    const json = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content ?? "";
    return {
      text,
      inputTokens: json.usage?.prompt_tokens ?? 0,
      outputTokens: json.usage?.completion_tokens ?? 0,
      truncated: json.choices?.[0]?.finish_reason === "length",
    };
  } catch (error) {
    if (error instanceof AiPlannerError) throw error;
    if (req.signal?.aborted) throw new AiPlannerError("aborted", "AI planning was cancelled.");
    if ((error as Error).name === "TimeoutError" || (error as Error).name === "AbortError") {
      throw new AiPlannerError("timeout", "The AI provider timed out while planning your trip.");
    }
    throw new AiPlannerError("provider", `Could not reach the AI provider: ${(error as Error).message}`);
  }
}

/** One retry for a blank, unreadable or failed reply. Each attempt is a billed provider call. */
const MAX_CALL_ATTEMPTS = 2;

/**
 * Runs a structured JSON completion against the configured AI provider, retrying a blank or unreadable reply.
 */
export async function completeJson<T>(
  req: JsonCompletionRequest,
  validate: (raw: unknown) => T,
): Promise<JsonCompletionResult<T>> {
  const active = resolveLiveEngine(req.engine);
  if (!active) {
    const envHint =
      req.engine === "anthropic"
        ? "Set ANTHROPIC_API_KEY on this server to use Claude."
        : req.engine === "deepseek"
          ? "Set DEEPSEEK_API_KEY on this server to use DeepSeek."
          : "Set ANTHROPIC_API_KEY, OPENAI_API_KEY or DEEPSEEK_API_KEY, or use Standard Planning.";
    throw new AiPlannerError("unavailable", `The selected AI provider is not configured. ${envHint}`);
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_CALL_ATTEMPTS; attempt++) {
    try {
      const model = req.model ?? active.model;
      const { text, inputTokens, outputTokens, truncated } = await callProvider(active.engine, model, req);
      let parsed: unknown;
      try {
        parsed = extractJsonObject(text);
      } catch (error) {
        console.warn(
          JSON.stringify({ msg: "llm_unreadable", requestId: currentRequestId(), engine: active.engine, model, truncated, chars: text.length, start: text.slice(0, 160) }),
        );
        if (!truncated) throw error;
        throw new AiPlannerError("parse", "The AI reply was cut off before it finished (it reached the output limit).");
      }
      const data = validate(parsed);
      return {
        data,
        engine: active.engine,
        model,
        reply: text,
        usage: {
          inputTokens,
          outputTokens,
          estimatedCostUsd: estimateCostUsd(active.engine, inputTokens, outputTokens),
        },
      };
    } catch (error) {
      lastError = error;
      // A timed-out call already used its whole time slot; a second one rarely fits in the request.
      if (error instanceof AiPlannerError && (error.code === "aborted" || error.code === "unavailable" || error.code === "timeout")) throw error;
      if (attempt < MAX_CALL_ATTEMPTS - 1) await new Promise((r) => setTimeout(r, 600));
    }
  }
  throw lastError instanceof AiPlannerError
    ? lastError
    : new AiPlannerError("provider", lastError instanceof Error ? lastError.message : "AI planning failed.");
}

export function addUsage(a: LlmUsage, b: LlmUsage): LlmUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    estimatedCostUsd: Number((a.estimatedCostUsd + b.estimatedCostUsd).toFixed(5)),
  };
}
