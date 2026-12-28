export type PlanningProvider = "deepseek" | "anthropic";

export interface PlanningModel {
  id: string;
  label: string;
  bestForPlanning: boolean;
}

const PLANNING_MODELS: Record<PlanningProvider, PlanningModel[]> = {
  deepseek: [
    { id: "deepseek-reasoner", label: "DeepSeek Reasoner", bestForPlanning: true },
    { id: "deepseek-chat", label: "DeepSeek Chat", bestForPlanning: false },
  ],
  anthropic: [
    { id: "claude-opus-5-6", label: "Opus 5.6", bestForPlanning: true },
    { id: "claude-sonnet-5-6", label: "Sonnet 5.6", bestForPlanning: false },
  ],
};

export function planningModelsFor(engine: PlanningProvider): PlanningModel[] {
  return PLANNING_MODELS[engine];
}

export function bestPlanningModel(engine: PlanningProvider): string {
  return PLANNING_MODELS[engine].find((model) => model.bestForPlanning)!.id;
}

/** The provider's faster, cheaper model, for short stages that only read or summarise. */
export function lightPlanningModel(engine: PlanningProvider): string {
  return PLANNING_MODELS[engine].find((model) => !model.bestForPlanning)!.id;
}

/** Returns the chosen model, the provider's best model when none is chosen, or null when the model is not on that provider's list. */
export function resolvePlanningModel(engine: PlanningProvider, requested?: string): string | null {
  if (!requested) return bestPlanningModel(engine);
  return PLANNING_MODELS[engine].some((model) => model.id === requested) ? requested : null;
}

export function isPlanningProvider(engine: string): engine is PlanningProvider {
  return engine === "deepseek" || engine === "anthropic";
}
