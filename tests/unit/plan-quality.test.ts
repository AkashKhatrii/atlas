import { afterEach, describe, expect, it, vi } from "vitest";
import { serverEnv } from "@/config/server-env";
import {
  MAX_PLAN_ATTEMPTS,
  RATING_THRESHOLD,
  attemptClears,
  betterAttempt,
  checklistClear,
  retryTarget,
  type RatedAttempt,
} from "@/features/ai/planner/quality-loop";
import { rateItinerary, ratingEngineFor } from "@/features/ai/planner/rate";

const clean = { severity: "medium" as const, code: "thin-day" };
const highDay = { severity: "high" as const, code: "heavy-travel" };
const highRoute = { severity: "high" as const, code: "route-order" };
const critical = { severity: "critical" as const, code: "closed-day" };

describe("plan quality gate", () => {
  it("treats a checklist with no critical or high issue as clear", () => {
    expect(checklistClear([clean])).toBe(true);
    expect(checklistClear([highDay])).toBe(false);
    expect(checklistClear([critical])).toBe(false);
  });

  it("keeps a clean checklist when the other model rates it 75", () => {
    expect(RATING_THRESHOLD).toBe(75);
    expect(attemptClears([clean], { score: 75, reason: "Fits the request.", weakPart: "days" })).toBe(true);
  });

  it("retries a clean checklist when the other model rates it 74", () => {
    expect(attemptClears([clean], { score: 74, reason: "Days feel thin.", weakPart: "days" })).toBe(false);
  });

  it("retries a high checklist issue even when the rating is high", () => {
    expect(attemptClears([highDay], { score: 90, reason: "Looks pleasant.", weakPart: "days" })).toBe(false);
  });

  it("keeps a clean checklist when the second rating was skipped", () => {
    expect(attemptClears([clean], null)).toBe(true);
  });

  it("retries a high checklist issue when the second rating was skipped", () => {
    expect(attemptClears([highDay], null)).toBe(false);
  });
});

describe("retry target", () => {
  it("redesigns the route when a route issue is critical or high", () => {
    expect(retryTarget([highRoute], { score: 80, reason: "Fine.", weakPart: "days" })).toBe("route");
  });

  it("redesigns the route when the rating names the route as the weak part", () => {
    expect(retryTarget([clean], { score: 70, reason: "Bases are in the wrong order.", weakPart: "route" })).toBe("route");
  });

  it("rebuilds the days when the miss is about the days", () => {
    expect(retryTarget([highDay], { score: 70, reason: "Day 2 is too heavy.", weakPart: "days" })).toBe("days");
  });
});

describe("best attempt", () => {
  const attempt = (partial: Partial<RatedAttempt> & Pick<RatedAttempt, "cleared" | "checklistScore">): RatedAttempt => ({
    ratingScore: null,
    ...partial,
  });

  it("prefers a trip that cleared its bar", () => {
    const kept = attempt({ cleared: true, checklistScore: 80, ratingScore: 76 });
    const missed = attempt({ cleared: false, checklistScore: 90, ratingScore: 74 });
    expect(betterAttempt(missed, kept)).toBe(true);
    expect(betterAttempt(kept, missed)).toBe(false);
  });

  it("prefers the higher rating when both trips were rated", () => {
    const lower = attempt({ cleared: false, checklistScore: 88, ratingScore: 70 });
    const higher = attempt({ cleared: false, checklistScore: 80, ratingScore: 74 });
    expect(betterAttempt(lower, higher)).toBe(true);
  });

  it("uses the checklist score when ratings are equal or one rating was skipped", () => {
    const lower = attempt({ cleared: false, checklistScore: 70, ratingScore: 72 });
    const higher = attempt({ cleared: false, checklistScore: 80, ratingScore: 72 });
    expect(betterAttempt(lower, higher)).toBe(true);
    const skipped = attempt({ cleared: true, checklistScore: 86 });
    const rated = attempt({ cleared: true, checklistScore: 80, ratingScore: 90 });
    expect(betterAttempt(rated, skipped)).toBe(true);
  });

  it("allows 4 extra attempts after the first plan", () => {
    expect(MAX_PLAN_ATTEMPTS).toBe(5);
  });
});

const savedEnv = { ...serverEnv };

afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(serverEnv, savedEnv);
});

describe("rating model", () => {
  it("asks Claude to rate a DeepSeek plan and DeepSeek to rate a Claude plan", () => {
    serverEnv.anthropicKey = "ant-key";
    serverEnv.deepseekKey = "deep-key";
    expect(ratingEngineFor("deepseek")).toBe("anthropic");
    expect(ratingEngineFor("anthropic")).toBe("deepseek");
  });

  it("skips the rating when the other model has no key", () => {
    serverEnv.anthropicKey = "";
    serverEnv.deepseekKey = "deep-key";
    expect(ratingEngineFor("deepseek")).toBeNull();
  });

  it("uses DeepSeek, otherwise Claude, when the planner is another provider", () => {
    serverEnv.deepseekKey = "deep-key";
    serverEnv.anthropicKey = "ant-key";
    expect(ratingEngineFor("openai")).toBe("deepseek");
    serverEnv.deepseekKey = "";
    expect(ratingEngineFor("openai")).toBe("anthropic");
  });

  it("reads a rating from the other model", async () => {
    serverEnv.anthropicKey = "ant-key";
    serverEnv.anthropicModel = "claude-sonnet-5-6";
    serverEnv.deepseekKey = "deep-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            content: [{ type: "text", text: JSON.stringify({
              score: 81,
              reason: "The days match a relaxed pace.",
              missing: ["A quieter afternoon on day 2."],
              feedback: "Leave one unhurried afternoon and keep the lake stop.",
              weakPart: "days",
            }) }],
            usage: { input_tokens: 20, output_tokens: 10 },
          }),
          { headers: { "content-type": "application/json" } },
        ),
      ),
    );

    const rated = await rateItinerary({
      planner: "deepseek",
      requestSummary: "2 relaxed days in Zurich",
      routeRationale: "One base in Zurich.",
      arrival: "zurich",
      departure: "zurich",
      journeys: [{ day: 1, from: "zurich", to: "zermatt" }],
      days: [{ day: 1, base: "zermatt", stops: [] }],
      checklistScore: 92,
      issues: [],
    });

    const ratingBody = JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body ?? "{}")) as { messages?: { content?: string }[] };
    const ratingUser = JSON.parse(ratingBody.messages?.[0]?.content ?? "{}") as { arrival?: string; departure?: string; journeys?: { to: string }[] };
    expect(ratingUser.arrival).toBe("zurich");
    expect(ratingUser.departure).toBe("zurich");
    expect(ratingUser.journeys?.[0]?.to).toBe("zermatt");

    expect("rating" in rated && rated.rating).toEqual({
      score: 81,
      reason: "The days match a relaxed pace.",
      missing: ["A quieter afternoon on day 2."],
      feedback: "Leave one unhurried afternoon and keep the lake stop.",
      weakPart: "days",
    });
    expect("engine" in rated && rated.engine).toBe("anthropic");
    expect("model" in rated && rated.model).toBe("claude-opus-5-6");
  });

  it("rates a Claude plan with the DeepSeek reasoner", async () => {
    serverEnv.anthropicKey = "ant-key";
    serverEnv.deepseekKey = "deep-key";
    serverEnv.deepseekModel = "deepseek-chat";
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({
            score: 80,
            reason: "The pace fits.",
            missing: [],
            feedback: "Keep this plan.",
            weakPart: "days",
          }) } }],
          usage: { prompt_tokens: 12, completion_tokens: 8 },
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const rated = await rateItinerary({
      planner: "anthropic",
      requestSummary: "2 relaxed days in Zurich",
      routeRationale: "One base in Zurich.",
      days: [{ day: 1, base: "zurich", stops: ["zurich"] }],
      checklistScore: 92,
      issues: [],
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}"));
    expect(body.model).toBe("deepseek-reasoner");
    expect("model" in rated && rated.model).toBe("deepseek-reasoner");
  });

  it("leaves enough room for Claude thinking and the rating notes", async () => {
    serverEnv.anthropicKey = "ant-key";
    serverEnv.anthropicModel = "claude-sonnet-5-6";
    serverEnv.deepseekKey = "deep-key";
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          content: [{ type: "text", text: JSON.stringify({
            score: 81,
            reason: "The days match a relaxed pace.",
            missing: [],
            feedback: "Keep this plan.",
            weakPart: "days",
          }) }],
          usage: { input_tokens: 20, output_tokens: 10 },
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await rateItinerary({
      planner: "deepseek",
      requestSummary: "2 relaxed days in Zurich",
      routeRationale: "One base in Zurich.",
      days: [{ day: 1, base: "zurich", stops: ["zurich"] }],
      checklistScore: 92,
      issues: [],
    });

    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "{}"));
    expect(body.max_tokens).toBeGreaterThanOrEqual(3000);
  });

  it("returns no rating when the other model sends unusable JSON", async () => {
    serverEnv.anthropicKey = "ant-key";
    serverEnv.deepseekKey = "deep-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ content: [{ type: "text", text: "not json" }], usage: { input_tokens: 4, output_tokens: 2 } }), {
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    await expect(
      rateItinerary({
        planner: "deepseek",
        requestSummary: "2 days",
        routeRationale: "Zurich",
        days: [],
        checklistScore: 80,
        issues: [],
      }),
    ).resolves.toEqual({ skipped: true, reason: "The checker reply was cut off or could not be read." });
  });
});
