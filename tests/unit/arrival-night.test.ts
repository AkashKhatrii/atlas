import { describe, expect, it } from "vitest";
import { keepArrivalNight } from "@/features/ai/planner/repair";
import type { ProposedRoute } from "@/features/ai/planner/types";

const route = (bases: { baseSlug: string; nights: number }[]): ProposedRoute => ({
  bases: bases.map((base) => ({ ...base, regionName: base.baseSlug, why: "Stay" })),
  excluded: [],
  routeRationale: "A loop.",
  challenges: [],
});

describe("arrival night", () => {
  it("puts the first night in the arrival city when the arrival time is unknown", () => {
    const kept = keepArrivalNight(route([
      { baseSlug: "zermatt", nights: 2 },
      { baseSlug: "interlaken", nights: 3 },
      { baseSlug: "lucerne", nights: 2 },
    ]), { days: 8, arrivalHour: null, arrivalSlug: "zurich" });

    expect(kept.bases.map((base) => [base.baseSlug, base.nights])).toEqual([
      ["zurich", 1],
      ["zermatt", 2],
      ["interlaken", 2],
      ["lucerne", 2],
    ]);
  });

  it("leaves the route unchanged when an arrival time is known", () => {
    const original = route([{ baseSlug: "zermatt", nights: 2 }, { baseSlug: "lucerne", nights: 1 }]);
    expect(keepArrivalNight(original, { days: 4, arrivalHour: 11, arrivalSlug: "zurich" })).toEqual(original);
  });

  it("leaves a one-day trip unchanged", () => {
    const original = route([{ baseSlug: "zermatt", nights: 0 }]);
    expect(keepArrivalNight(original, { days: 1, arrivalHour: null, arrivalSlug: "zurich" })).toEqual(original);
  });

  it("keeps a route that already starts in the arrival city", () => {
    const original = route([{ baseSlug: "zurich", nights: 1 }, { baseSlug: "lucerne", nights: 2 }]);
    expect(keepArrivalNight(original, { days: 4, arrivalHour: null, arrivalSlug: "zurich" })).toEqual(original);
  });
});
