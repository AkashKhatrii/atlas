import "server-only";
import { serverEnv } from "@/config/server-env";
import { assistantEngine } from "./engine";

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

/** Rough reference per-1M-token USD rates for usage tracking (approximate, not billing). */
const RATES_PER_M: Record<LiveAiEngine, { input: number; output: number }> = {
  anthropic: { input: 3, output: 15 },
  openai: { input: 0.25, output: 2 },
  deepseek: { input: 0.27, output: 1.1 },
};

export function estimateCostUsd(engine: LiveAiEngine, inputTokens: number, outputTokens: number): number {
  const r = RATES_PER_M[engine];
  return Number((((inputTokens * r.input + outputTokens * r.output) / 1_000_000)).toFixed(5));
}

export function activeLiveEngine(): { engine: LiveAiEngine; model: string } | null {
  const engine = assistantEngine();
  if (engine === "offline") return null;
  const model =
    engine === "anthropic" ? serverEnv.anthropicModel : engine === "openai" ? serverEnv.openaiModel : serverEnv.deepseekModel;
  return { engine, model };
}

/**
 * Optional model override for one planner stage. Only DeepSeek has per-stage overrides
 * (DEEPSEEK_ROUTE_MODEL, DEEPSEEK_DAYS_MODEL); other providers always use their single configured model.
 */
export function deepseekStageModel(stage: "route" | "days"): string | undefined {
  if (assistantEngine() !== "deepseek") return undefined;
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
      return JSON.parse(candidate.slice(start, end + 1));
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
  /** Overrides the provider's configured model for this call (see `deepseekStageModel`). */
  model?: string;
}

export interface JsonCompletionResult<T> {
  data: T;
  engine: LiveAiEngine;
  model: string;
  usage: LlmUsage;
}

async function callProvider(
  engine: LiveAiEngine,
  model: string,
  req: JsonCompletionRequest,
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  // Reasoning models think before answering, so they need more output room and time.
  const reasoner = engine === "deepseek" && isDeepseekReasoner(model);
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
          max_tokens: req.maxTokens ?? 2048,
          system: req.system,
          messages: [{ role: "user", content: req.user }],
        }),
        signal,
      });
      if (!res.ok) throw new AiPlannerError("provider", `Anthropic returned HTTP ${res.status}.`);
      const json = (await res.json()) as {
        content?: { type: string; text?: string }[];
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = (json.content ?? []).filter((b) => b.type === "text" && b.text).map((b) => b.text).join("\n");
      return { text, inputTokens: json.usage?.input_tokens ?? 0, outputTokens: json.usage?.output_tokens ?? 0 };
    }

    const url = engine === "deepseek" ? `${serverEnv.deepseekBaseUrl}/chat/completions` : "https://api.openai.com/v1/chat/completions";
    const key = engine === "deepseek" ? serverEnv.deepseekKey : serverEnv.openaiKey;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        max_tokens: reasoner ? Math.max(req.maxTokens ?? 2048, 12_000) : (req.maxTokens ?? 2048),
        // The reasoner ignores sampling controls, so only send temperature to chat models.
        ...(reasoner ? {} : { temperature: 0.2 }),
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
      }),
      signal,
    });
    if (!res.ok) throw new AiPlannerError("provider", `${engine === "deepseek" ? "DeepSeek" : "OpenAI"} returned HTTP ${res.status}.`);
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content ?? "";
    return { text, inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: json.usage?.completion_tokens ?? 0 };
  } catch (error) {
    if (error instanceof AiPlannerError) throw error;
    if (req.signal?.aborted) throw new AiPlannerError("aborted", "AI planning was cancelled.");
    if ((error as Error).name === "TimeoutError" || (error as Error).name === "AbortError") {
      throw new AiPlannerError("timeout", "The AI provider timed out while planning your trip.");
    }
    throw new AiPlannerError("provider", `Could not reach the AI provider: ${(error as Error).message}`);
  }
}

/**
 * Runs a structured JSON completion against the configured AI provider with a single retry on transient failure.
 */
export async function completeJson<T>(
  req: JsonCompletionRequest,
  validate: (raw: unknown) => T,
): Promise<JsonCompletionResult<T>> {
  const active = activeLiveEngine();
  if (!active) {
    throw new AiPlannerError(
      "unavailable",
      "No AI provider key is configured on this server. Set ANTHROPIC_API_KEY, OPENAI_API_KEY or DEEPSEEK_API_KEY, or use Standard Planning.",
    );
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const model = req.model ?? active.model;
      const { text, inputTokens, outputTokens } = await callProvider(active.engine, model, req);
      const parsed = extractJsonObject(text);
      const data = validate(parsed);
      return {
        data,
        engine: active.engine,
        model,
        usage: {
          inputTokens,
          outputTokens,
          estimatedCostUsd: estimateCostUsd(active.engine, inputTokens, outputTokens),
        },
      };
    } catch (error) {
      lastError = error;
      if (error instanceof AiPlannerError && (error.code === "aborted" || error.code === "unavailable")) throw error;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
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
