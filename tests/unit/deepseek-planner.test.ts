import { afterEach, describe, expect, it, vi } from "vitest";
import { serverEnv } from "@/config/server-env";
import { completeJson, deepseekStageModel, isDeepseekReasoner } from "@/features/ai/llm";
import { keepSourcedDining } from "@/features/ai/planner/days";

const savedEnv = { ...serverEnv };

function useDeepseek(overrides: Partial<typeof serverEnv> = {}) {
  Object.assign(serverEnv, {
    aiProvider: "deepseek",
    deepseekKey: "test-key",
    deepseekModel: "deepseek-chat",
    deepseekRouteModel: "",
    deepseekDaysModel: "",
    anthropicKey: "",
    openaiKey: "",
    ...overrides,
  });
}

function captureFetch(content = '{"ok":true}') {
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), {
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return bodies;
}

afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(serverEnv, savedEnv);
});

describe("DeepSeek stage models", () => {
  it("uses the configured chat model by default, with the usual sampling temperature", async () => {
    useDeepseek();
    const bodies = captureFetch();
    const res = await completeJson({ system: "s", user: "u" }, (raw) => raw);
    expect(res.model).toBe("deepseek-chat");
    expect(bodies[0].model).toBe("deepseek-chat");
    expect(bodies[0].temperature).toBe(0.2);
  });

  it("lets the days and route stages use their own DeepSeek model", async () => {
    useDeepseek({ deepseekDaysModel: "deepseek-reasoner", deepseekRouteModel: "deepseek-chat" });
    expect(deepseekStageModel("days")).toBe("deepseek-reasoner");
    expect(deepseekStageModel("route")).toBe("deepseek-chat");

    const bodies = captureFetch();
    const res = await completeJson({ system: "s", user: "u", model: deepseekStageModel("days") }, (raw) => raw);
    expect(res.model).toBe("deepseek-reasoner");
    expect(bodies[0].model).toBe("deepseek-reasoner");
  });

  it("does not send temperature to the reasoner and gives it room to think", async () => {
    useDeepseek({ deepseekDaysModel: "deepseek-reasoner" });
    const bodies = captureFetch();
    await completeJson({ system: "s", user: "u", maxTokens: 6000, model: deepseekStageModel("days") }, (raw) => raw);
    expect(bodies[0]).not.toHaveProperty("temperature");
    expect(Number(bodies[0].max_tokens)).toBeGreaterThanOrEqual(12_000);
  });

  it("has no per-stage override when no stage model is set or another provider is active", () => {
    useDeepseek();
    expect(deepseekStageModel("days")).toBeUndefined();
    useDeepseek({ aiProvider: "anthropic", deepseekDaysModel: "deepseek-reasoner" });
    expect(deepseekStageModel("days")).toBeUndefined();
  });

  it("recognises reasoner model names", () => {
    expect(isDeepseekReasoner("deepseek-reasoner")).toBe(true);
    expect(isDeepseekReasoner("deepseek-chat")).toBe(false);
  });
});

describe("sourced dining notes", () => {
  const days = [
    { dayIndex: 0, diningNote: "Dining areas around the old town." },
    { dayIndex: 1 },
  ];

  it("removes diningNote when the research dossier has no dining areas", () => {
    const out = keepSourcedDining(days, false);
    expect(out[0]).not.toHaveProperty("diningNote");
    expect(out[1]).toEqual({ dayIndex: 1 });
  });

  it("keeps diningNote when dining areas were supplied", () => {
    expect(keepSourcedDining(days, true)).toEqual(days);
  });
});
