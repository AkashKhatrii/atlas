import { describe, expect, it } from "vitest";
import { bestPlanningModel, planningModelsFor, resolvePlanningModel } from "@/features/ai/planning-models";
import { draftRequestSchema } from "@/lib/validation/api";

describe("planning model list", () => {
  it("offers two DeepSeek models and marks the reasoner best for planning", () => {
    expect(planningModelsFor("deepseek").map((model) => [model.id, model.bestForPlanning])).toEqual([
      ["deepseek-reasoner", true],
      ["deepseek-chat", false],
    ]);
    expect(bestPlanningModel("deepseek")).toBe("deepseek-reasoner");
  });

  it("offers Opus 5.6 and Sonnet 5.6 and marks Opus best for planning", () => {
    expect(planningModelsFor("anthropic").map((model) => [model.id, model.bestForPlanning])).toEqual([
      ["claude-opus-5-6", true],
      ["claude-sonnet-5-6", false],
    ]);
    expect(bestPlanningModel("anthropic")).toBe("claude-opus-5-6");
  });

  it("uses the provider's best model when none is chosen", () => {
    expect(resolvePlanningModel("deepseek")).toBe("deepseek-reasoner");
    expect(resolvePlanningModel("anthropic")).toBe("claude-opus-5-6");
  });

  it("keeps a model from the chosen provider", () => {
    expect(resolvePlanningModel("deepseek", "deepseek-chat")).toBe("deepseek-chat");
    expect(resolvePlanningModel("anthropic", "claude-sonnet-5-6")).toBe("claude-sonnet-5-6");
  });

  it("rejects a model from the other provider", () => {
    expect(resolvePlanningModel("deepseek", "claude-opus-5-6")).toBeNull();
    expect(resolvePlanningModel("anthropic", "deepseek-reasoner")).toBeNull();
  });
});

describe("plan request model", () => {
  it("keeps the chosen planning model", () => {
    const parsed = draftRequestSchema.parse({
      countries: ["CH"],
      days: 3,
      startDate: null,
      travelers: 2,
      mode: "transit",
      pace: "balanced",
      interests: [],
      aiEngine: "anthropic",
      aiModel: "claude-opus-5-6",
    });
    expect(parsed.aiModel).toBe("claude-opus-5-6");
  });
});
