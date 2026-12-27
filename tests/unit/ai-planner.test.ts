import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { serverEnv } from "@/config/server-env";
import { listCountries, listPlaces } from "@/features/destinations/catalog";
import { AiPlannerError } from "@/features/ai/llm";
import { runAiTripPlanner } from "@/features/ai/planner/orchestrator";
import { buildTripProfile } from "@/features/ai/planner/profile";
import { researchTrip } from "@/features/ai/planner/research";
import { validateProposedItinerary } from "@/features/ai/planner/validate";
import { clearResearchCache } from "@/features/research/cache";
import { planTrip } from "@/features/planning/engine";
import { tripSchema } from "@/lib/validation/trip";

const places = listPlaces();
const countryNames = Object.fromEntries(listCountries().map((c) => [c.code, c.name]));
const savedEnv = { ...serverEnv };

beforeEach(() => {
  clearResearchCache();
  // Journey lookups use ATLAS's estimates here; live timetables are rate limited and out of scope.
  serverEnv.transitProvider = "none";
});

afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(serverEnv, savedEnv);
});

describe("AI trip planner — deterministic stages & validation", () => {
  it("filters explicit exclusions (religious, named slugs) out of the research dossier", async () => {
    const { profile } = await buildTripProfile(
      {
        countries: ["AE"],
        days: 6,
        startDate: "2027-02-10",
        travelers: 2,
        mode: "transit",
        pace: "relaxed",
        interests: ["beach", "landmark"],
        exclusions: ["religious"],
      },
      places,
    );
    const dossier = await researchTrip(profile, places);
    expect(dossier.candidates.length).toBeGreaterThan(0);
    expect(dossier.candidates.every((c) => !c.religious)).toBe(true);
    expect(dossier.sources.length).toBeGreaterThan(0);
  });

  it("flags closed weekdays, excluded stops, unknown slugs, and caps score on critical failures", async () => {
    const { profile } = await buildTripProfile(
      {
        countries: ["CH"],
        days: 2,
        startDate: "2027-06-14", // Monday — Kunsthaus Zurich is closed on Mondays
        travelers: 3,
        mode: "transit",
        pace: "balanced",
        interests: ["viewpoint", "mountain"],
        walkingTolerance: "low",
      },
      places,
    );
    profile.explicitExclusions.push("gornergrat");

    const validated = validateProposedItinerary({
      proposedDays: [
        {
          dayIndex: 0,
          baseSlug: "zurich",
          staySlug: "zurich",
          summary: "Monday arrival",
          stops: [
            { slug: "kunsthaus-zurich", why: "Art museum" },
            { slug: "gornergrat", why: "Should be caught as excluded" },
            { slug: "not-a-real-slug", why: "Should be caught as unknown" },
          ],
        },
        {
          dayIndex: 1,
          baseSlug: "zurich",
          staySlug: null,
          summary: "Day 2",
          stops: [{ slug: "lucerne", why: "Lake town" }],
        },
      ],
      route: {
        bases: [{ baseSlug: "zurich", nights: 1, regionName: "Zurich", why: "Central base" }],
        excluded: [],
        routeRationale: "Simple 2-day base in Zurich.",
        challenges: [],
      },
      profile,
      places,
      countryNames,
    });

    const codes = validated.issues.map((i) => i.code);
    expect(codes).toContain("closed-day");
    expect(codes).toContain("excluded");
    expect(codes).toContain("unknown-slug");
    expect(validated.quality.score).toBeLessThanOrEqual(65);
    expect(() => tripSchema.parse(validated.trip)).not.toThrow();
  });

  it("keeps Standard Planning working with no AI provider configured", () => {
    serverEnv.aiProvider = "offline";
    const result = planTrip(
      {
        countries: ["AE"],
        days: 6,
        startDate: "2027-02-10",
        travelers: 2,
        mode: "transit",
        pace: "balanced",
        interests: ["landmark", "beach"],
        exclusions: ["religious"],
      },
      places,
      countryNames,
    );
    expect(result.trip.days).toHaveLength(6);
    expect(() => tripSchema.parse(result.trip)).not.toThrow();
  });
});

describe("AI trip planner — orchestrator, refinement loop & failure handling", () => {
  it("fails cleanly with AiPlannerError('unavailable') when no provider key is set", async () => {
    serverEnv.aiProvider = "offline";
    await expect(
      runAiTripPlanner({
        input: {
          countries: ["CH"],
          days: 2,
          startDate: "2027-06-14",
          travelers: 2,
          mode: "transit",
          pace: "balanced",
          interests: ["mountain"],
        },
        places,
        countryNames,
      }),
    ).rejects.toMatchObject({ name: "AiPlannerError", code: "unavailable" });
  });

  it("runs all 6 stages, refines a closed-day issue, and outputs a valid AI-planned Trip", async () => {
    serverEnv.aiProvider = "deepseek";
    serverEnv.deepseekKey = "test-key";
    serverEnv.deepseekModel = "deepseek-chat";
    serverEnv.anthropicKey = "";

    const replies = [
      // Stage 1: intent
      JSON.stringify({
        summary: "2-day relaxed Zurich & Lucerne trip, no Gornergrat",
        extractedPreferences: ["relaxed pace"],
        explicitExclusions: ["gornergrat"],
        minimalWalking: true,
      }),
      // Stage 3: route
      JSON.stringify({
        bases: [{ baseSlug: "zurich", nights: 1, regionName: "Zurich", why: "Easy rail hub" }],
        excluded: [{ slugOrName: "gornergrat", reason: "Excluded by traveller" }],
        routeRationale: "One base in Zurich keeps travel light.",
        challenges: [],
      }),
      // Stage 4: initial days (intentionally puts Kunsthaus Zurich on Monday to trigger Stage 5 refinement!)
      JSON.stringify({
        days: [
          {
            dayIndex: 0,
            baseSlug: "zurich",
            staySlug: "zurich",
            summary: "Monday in Zurich",
            stops: [{ slug: "kunsthaus-zurich", why: "Art museum" }],
          },
          {
            dayIndex: 1,
            baseSlug: "zurich",
            staySlug: null,
            summary: "Tuesday in Lucerne",
            stops: [{ slug: "lucerne", why: "Lakefront" }],
          },
        ],
      }),
      // Stage 5 refinement pass 1: moves Kunsthaus Zurich to Tuesday (open!) and puts Zurich on Monday
      JSON.stringify({
        days: [
          {
            dayIndex: 0,
            baseSlug: "zurich",
            staySlug: "zurich",
            summary: "Monday stroll in Zurich",
            stops: [{ slug: "zurich", why: "Old town walk" }],
          },
          {
            dayIndex: 1,
            baseSlug: "zurich",
            staySlug: null,
            summary: "Tuesday art & lake",
            stops: [{ slug: "kunsthaus-zurich", why: "Open on Tuesday" }],
          },
        ],
      }),
      // Stage 6: review
      JSON.stringify({
        summary: "Balanced 2-day plan with no closed-day conflicts.",
        tradeOffs: ["Kept to one base to minimise packing."],
      }),
    ];

    let call = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (!String(url).includes("chat/completions")) {
          return new Response("<html>Official page</html>", { status: 200 });
        }
        const content = replies[call++] ?? "{}";
        return new Response(
          JSON.stringify({
            choices: [{ message: { content } }],
            usage: { prompt_tokens: 100, completion_tokens: 50 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const stagesSeen: string[] = [];
    const result = await runAiTripPlanner({
      input: {
        countries: ["CH"],
        days: 2,
        startDate: "2027-06-14",
        travelers: 2,
        mode: "transit",
        pace: "relaxed",
        interests: ["viewpoint"],
        instructions: "Parent-friendly, low walking, skip Gornergrat.",
      },
      places,
      countryNames,
      onProgress: (ev) => stagesSeen.push(`${ev.stage}:${ev.status}`),
    });

    expect(call).toBe(5); // intent + route + days + 1 refinement + review
    const bodies = vi.mocked(fetch).mock.calls.map(([, init]) => String((init as RequestInit | undefined)?.body ?? ""));
    const routeCall = JSON.parse(bodies.find((b) => b.includes("Stage 3"))!) as { messages: { role: string; content: string }[] };
    const routePayload = JSON.parse(routeCall.messages.find((m) => m.role === "user")!.content) as { journeyTimes?: { minutes: number }[] };
    expect(routePayload.journeyTimes?.length).toBeGreaterThan(0);
    expect(stagesSeen).toContain("intent:done");
    expect(stagesSeen).toContain("research:done");
    expect(stagesSeen).toContain("route:done");
    expect(stagesSeen).toContain("days:done");
    expect(stagesSeen).toContain("validate:done");
    expect(stagesSeen).toContain("rate:done");
    expect(stagesSeen).toContain("review:done");
    expect(result.trip.aiPlan?.rating).toMatchObject({ skipped: true, attempts: 1 });
    expect(result.trip.planningMode).toBe("ai");
    expect(result.trip.aiPlan?.engine).toBe("deepseek");
    expect(result.trip.days[0].stops[0].placeSlug).toBe("zurich");
    expect(result.trip.days[1].stops[0].placeSlug).toBe("kunsthaus-zurich");
    expect(result.usage.inputTokens).toBe(500);
    expect(() => tripSchema.parse(result.trip)).not.toThrow();
  });

  it("throws AiPlannerError on provider HTTP error without returning a partial trip", async () => {
    serverEnv.aiProvider = "deepseek";
    serverEnv.deepseekKey = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Service Unavailable", { status: 503 })),
    );

    await expect(
      runAiTripPlanner({
        input: {
          countries: ["IT"],
          days: 4,
          startDate: "2027-05-10",
          travelers: 2,
          mode: "transit",
          pace: "balanced",
          interests: ["landmark"],
        },
        places,
        countryNames,
      }),
    ).rejects.toBeInstanceOf(AiPlannerError);
  });
});
