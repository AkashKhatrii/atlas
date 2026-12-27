import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serverEnv } from "@/config/server-env";
import { listCountries, listPlaces } from "@/features/destinations/catalog";
import { runAiTripPlanner } from "@/features/ai/planner/orchestrator";
import { clearResearchCache } from "@/features/research/cache";
import { tripSchema } from "@/lib/validation/trip";

const places = listPlaces();
const countryNames = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));
const savedEnv = { ...serverEnv };

const intent = JSON.stringify({
  summary: "2-day relaxed Zurich trip",
  extractedPreferences: ["relaxed pace"],
  explicitExclusions: [],
  minimalWalking: false,
});

const route = JSON.stringify({
  bases: [{ baseSlug: "zurich", nights: 1, regionName: "Zurich", why: "Easy rail hub" }],
  excluded: [],
  routeRationale: "One base in Zurich keeps travel light.",
  challenges: [],
});

const days = JSON.stringify({
  days: [
    { dayIndex: 0, baseSlug: "zurich", staySlug: "zurich", summary: "Monday stroll", stops: [{ slug: "zurich", why: "Old town" }] },
    { dayIndex: 1, baseSlug: "zurich", staySlug: null, summary: "Tuesday art", stops: [{ slug: "kunsthaus-zurich", why: "Open Tuesday" }] },
  ],
});

const review = JSON.stringify({
  summary: "A light two-day Zurich plan.",
  tradeOffs: ["One base keeps packing simple."],
});

const input = {
  countries: ["CH"],
  days: 2,
  startDate: "2027-06-14",
  travelers: 2,
  mode: "transit" as const,
  pace: "relaxed" as const,
  interests: ["viewpoint" as const],
  aiEngine: "deepseek" as const,
};

function rating(score: number, weakPart: "route" | "days" = "days") {
  return JSON.stringify({
    score,
    reason: `Rated ${score}.`,
    missing: score < 75 ? ["A lighter day that matches the requested pace."] : [],
    feedback: score < 75 ? "Shorten the heavier day and keep the main sights." : "Keep this plan.",
    weakPart,
  });
}

function anthropicResponse(content: string) {
  return new Response(JSON.stringify({ content: [{ type: "text", text: content }], usage: { input_tokens: 10, output_tokens: 8 } }), {
    headers: { "content-type": "application/json" },
  });
}

function deepseekResponse(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 8 } }), {
    headers: { "content-type": "application/json" },
  });
}

function stubModels(opts: { ratings: string[]; planner?: string[]; failDaysAfter?: number }) {
  const plannerReplies = opts.planner ?? [intent, route, days, review];
  let plannerCall = 0;
  let ratingCall = 0;
  let dayCalls = 0;
  const bodies: string[] = [];

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const href = String(url);
      if (!href.includes("anthropic.com") && !href.includes("chat/completions")) {
        return new Response("<html>Official page</html>", { status: 200 });
      }
      const body = String(init?.body ?? "");
      bodies.push(body);
      if (href.includes("anthropic.com")) {
        const content = opts.ratings[ratingCall++] ?? rating(80);
        return anthropicResponse(content);
      }
      if (body.includes("Stage 4")) {
        dayCalls += 1;
        if (opts.failDaysAfter !== undefined && dayCalls > opts.failDaysAfter) {
          return new Response("Service Unavailable", { status: 503 });
        }
      }
      const content = plannerReplies[plannerCall++] ?? review;
      return deepseekResponse(content);
    }),
  );

  return {
    bodies,
    ratingCalls: () => ratingCall,
    plannerCalls: () => plannerCall,
    dayCalls: () => dayCalls,
  };
}

beforeEach(() => {
  clearResearchCache();
  serverEnv.transitProvider = "none";
  serverEnv.aiProvider = "deepseek";
  serverEnv.deepseekKey = "test-key";
  serverEnv.deepseekModel = "deepseek-chat";
  serverEnv.anthropicKey = "ant-key";
  serverEnv.anthropicModel = "claude-sonnet-5-6";
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(serverEnv, savedEnv);
});

describe("Plan with AI quality loop", () => {
  it("keeps a clean trip rated 75 on the first attempt", async () => {
    const stub = stubModels({ ratings: [rating(75)] });
    const result = await runAiTripPlanner({ input, places, countryNames });

    expect(stub.ratingCalls()).toBe(1);
    expect(result.trip.aiPlan?.rating).toMatchObject({ score: 75, attempts: 1, skipped: false, engine: "anthropic" });
    expect(result.trip.days[1].stops[0].placeSlug).toBe("kunsthaus-zurich");
    expect(() => tripSchema.parse(result.trip)).not.toThrow();
  });

  it("retries a clean trip rated 74 and keeps the later trip when it reaches 75", async () => {
    const stub = stubModels({
      ratings: [rating(74), rating(82)],
      planner: [intent, route, days, days, review],
    });
    const result = await runAiTripPlanner({ input, places, countryNames });

    expect(stub.ratingCalls()).toBe(2);
    expect(stub.dayCalls()).toBe(2);
    expect(result.trip.aiPlan?.rating).toMatchObject({ score: 82, attempts: 2, skipped: false });
    const retryBody = stub.bodies.find((body) => body.includes("refinementRequired") && body.includes("Shorten the heavier day"));
    expect(retryBody).toBeTruthy();
    expect(retryBody).toContain("A lighter day that matches the requested pace.");
    const retryMessages = (JSON.parse(retryBody!) as { messages: { role: string; content: string }[] }).messages;
    expect(retryMessages.map((message) => message.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(retryMessages[2].content).toContain("kunsthaus-zurich");
    expect(retryMessages[3].content).toContain("Shorten the heavier day");
    expect(result.trip.aiPlan?.rating?.log).toHaveLength(2);
    expect(result.trip.aiPlan?.rating?.log?.[0]).toMatchObject({
      attempt: 1,
      ratingScore: 74,
      missing: ["A lighter day that matches the requested pace."],
      retry: "days",
      kept: false,
    });
    expect(result.trip.aiPlan?.rating?.log?.[1]).toMatchObject({ attempt: 2, ratingScore: 82, kept: true });
  });

  it("retries when a high checklist issue remains even if the rating is high", async () => {
    const closed = JSON.stringify({
      days: [
        { dayIndex: 0, baseSlug: "zurich", staySlug: "zurich", summary: "Monday museum", stops: [{ slug: "kunsthaus-zurich", why: "Closed Monday" }] },
        { dayIndex: 1, baseSlug: "zurich", staySlug: null, summary: "Tuesday stroll", stops: [{ slug: "zurich", why: "Old town" }] },
      ],
    });
    const stub = stubModels({
      ratings: [rating(92), rating(88)],
      // intent, route, closed days, 2 refinement passes that still leave the closed day, then a retry rebuild, then review
      planner: [intent, route, closed, closed, closed, days, review],
    });
    const result = await runAiTripPlanner({ input, places, countryNames });

    expect(stub.ratingCalls()).toBeGreaterThanOrEqual(2);
    expect(result.trip.days[0].stops[0].placeSlug).toBe("zurich");
    expect(result.trip.aiPlan?.rating?.score).toBe(88);
  });

  it("redesigns the route when the rating names the route as the weak part", async () => {
    const stub = stubModels({
      ratings: [rating(70, "route"), rating(84, "days")],
      planner: [intent, route, days, route, days, review],
    });
    await runAiTripPlanner({ input, places, countryNames });

    const routeCalls = stub.bodies.filter((body) => body.includes("Stage 3")).length;
    expect(routeCalls).toBeGreaterThanOrEqual(2);
    expect(stub.ratingCalls()).toBe(2);
  });

  it("returns the best trip after 4 extra attempts", async () => {
    const stub = stubModels({
      ratings: [rating(60), rating(70), rating(74), rating(68), rating(71)],
      planner: [intent, route, days, days, days, days, days, review],
    });
    const result = await runAiTripPlanner({ input, places, countryNames });

    expect(stub.ratingCalls()).toBe(5);
    expect(result.trip.aiPlan?.rating).toMatchObject({ score: 74, attempts: 5, skipped: false });
  });

  it("falls back to the checklist when the rating model has no key", async () => {
    serverEnv.anthropicKey = "";
    const stub = stubModels({ ratings: [], planner: [intent, route, days, review] });
    const result = await runAiTripPlanner({ input, places, countryNames });

    expect(stub.ratingCalls()).toBe(0);
    expect(result.trip.aiPlan?.rating).toMatchObject({ skipped: true, attempts: 1 });
    expect(result.trip.aiPlan?.rating?.score).toBeUndefined();
    expect(result.trip.aiPlan?.rating?.log?.[0]).toMatchObject({
      ratingSkipped: true,
      reason: "The other planning model is not configured.",
    });
  });

  it("still returns the planned trip when the review reply is not JSON", async () => {
    const stub = stubModels({
      ratings: [rating(80)],
      planner: [route, days, "   ", "   ", "   "],
    });
    const result = await runAiTripPlanner({ input, places, countryNames });

    expect(stub.ratingCalls()).toBe(1);
    expect(result.trip.days).toHaveLength(2);
    expect(result.trip.aiPlan?.summary).toBeTruthy();
    expect(() => tripSchema.parse(result.trip)).not.toThrow();
  });

  it("keeps the earlier trip when a retry fails", async () => {
    const stub = stubModels({
      ratings: [rating(70)],
      planner: [intent, route, days],
      failDaysAfter: 1,
    });
    const result = await runAiTripPlanner({ input, places, countryNames });

    expect(stub.dayCalls()).toBeGreaterThanOrEqual(2);
    expect(result.trip.aiPlan?.rating).toMatchObject({ score: 70, attempts: 1 });
    expect(result.trip.days).toHaveLength(2);
    expect(() => tripSchema.parse(result.trip)).not.toThrow();
  });

  it("plans every stage with the chosen model and rates with the other provider's best model", async () => {
    serverEnv.deepseekRouteModel = "deepseek-reasoner";
    serverEnv.deepseekDaysModel = "deepseek-reasoner";
    const stub = stubModels({ ratings: [rating(80)] });
    const result = await runAiTripPlanner({
      input: { ...input, instructions: "Keep the days relaxed and unhurried.", aiModel: "deepseek-chat" },
      places,
      countryNames,
    });

    const requests = stub.bodies.map((body) => JSON.parse(body) as { model?: string; messages?: { content?: string }[]; system?: { text?: string }[] | string });
    const plannerModels = requests
      .filter((body) => body.messages?.some((message) => message.content?.includes("Stage")))
      .map((body) => body.model);
    expect(plannerModels.length).toBeGreaterThanOrEqual(4);
    expect(new Set(plannerModels)).toEqual(new Set(["deepseek-chat"]));

    const ratingModels = requests
      .filter((body) => JSON.stringify(body).includes("You rate a validated ATLAS itinerary"))
      .map((body) => body.model);
    expect(ratingModels).toEqual(["claude-opus-5-6"]);
    expect(result.trip.aiPlan?.model).toBe("deepseek-chat");
    expect(result.trip.aiPlan?.rating?.model).toBe("claude-opus-5-6");
  });

  it("rejects a planning model from the other provider", async () => {
    await expect(
      runAiTripPlanner({
        input: { ...input, aiModel: "claude-opus-5-6" },
        places,
        countryNames,
      }),
    ).rejects.toMatchObject({ message: "That AI model is not available for the selected provider." });
  });
});
