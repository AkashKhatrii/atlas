export type PricedEngine = "anthropic" | "openai" | "deepseek";

/** Rough reference per-1M-token USD rates for usage tracking (approximate, not billing). */
const RATES_PER_M: Record<PricedEngine, { input: number; output: number }> = {
  anthropic: { input: 3, output: 15 },
  openai: { input: 0.25, output: 2 },
  deepseek: { input: 0.27, output: 1.1 },
};

export function estimateCostUsd(engine: PricedEngine, inputTokens: number, outputTokens: number): number {
  const r = RATES_PER_M[engine];
  return Number(((inputTokens * r.input + outputTokens * r.output) / 1_000_000).toFixed(5));
}
