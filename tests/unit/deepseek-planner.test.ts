import { afterEach, describe, expect, it, vi } from "vitest";
import { serverEnv } from "@/config/server-env";
import { AiPlannerError, availableLiveEngines, completeJson, deepseekStageModel, isDeepseekReasoner } from "@/features/ai/llm";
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

describe("AI model selection (DeepSeek vs Claude)", () => {
  it("routes requests to Anthropic when engine is 'anthropic', with prompt caching and effort", async () => {
    useDeepseek({ anthropicKey: "ant-key", anthropicModel: "claude-sonnet-5-6" });
    const urls: string[] = [];
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        urls.push(url);
        bodies.push(JSON.parse(String(init.body)));
        return new Response(
          JSON.stringify({
            content: [{ type: "text", text: '{"ok":true}' }],
            usage: { input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 50 },
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const res = await completeJson({ system: "s", user: "u", engine: "anthropic", effort: "low" }, (raw) => raw);
    expect(res.engine).toBe("anthropic");
    expect(res.model).toBe("claude-sonnet-5-6");
    expect(urls[0]).toBe("https://api.anthropic.com/v1/messages");
    expect(bodies[0].system).toEqual([{ type: "text", text: "s", cache_control: { type: "ephemeral" } }]);
    expect(bodies[0].output_config).toEqual({ effort: "low" });
    // 100 uncached + 0.1 * 1000 cache-read = 200 effective input tokens
    expect(res.usage.inputTokens).toBe(200);
  });

  it("throws unavailable when Claude is selected without ANTHROPIC_API_KEY", async () => {
    useDeepseek({ anthropicKey: "" });
    await expect(completeJson({ system: "s", user: "u", engine: "anthropic" }, (raw) => raw)).rejects.toThrow(AiPlannerError);
  });

  it("reports configuration status for both DeepSeek and Claude", () => {
    useDeepseek({ anthropicKey: "ant-key" });
    const list = availableLiveEngines();
    expect(list.map((p) => [p.engine, p.configured])).toEqual([
      ["deepseek", true],
      ["anthropic", true],
    ]);
    expect(list.find((p) => p.engine === "deepseek")?.models.map((model) => model.id)).toEqual(["deepseek-reasoner", "deepseek-chat"]);
    expect(list.find((p) => p.engine === "anthropic")?.models.map((model) => model.id)).toEqual(["claude-opus-5-6", "claude-sonnet-5-6"]);
  });

  it("keeps the assistant on the server model", async () => {
    useDeepseek({ anthropicKey: "ant-key", anthropicModel: "claude-sonnet-5-6", aiProvider: "anthropic" });
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(
          JSON.stringify({
            content: [{ type: "text", text: '{"ok":true}' }],
            usage: { input_tokens: 4, output_tokens: 2 },
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const res = await completeJson({ system: "s", user: "u" }, (raw) => raw);
    expect(res.model).toBe("claude-sonnet-5-6");
    expect(bodies[0].model).toBe("claude-sonnet-5-6");
  });
});

describe("unreadable model replies", () => {
  it("retries a blank reply and keeps the later JSON", async () => {
    useDeepseek();
    const replies = ["   ", '{"ok":true}'];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const content = replies.shift() ?? '{"ok":true}';
        return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), {
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const res = await completeJson({ system: "s", user: "u" }, (raw) => raw);
    expect(res.data).toEqual({ ok: true });
  });

  it("stops after two billed calls when neither reply is JSON", async () => {
    useDeepseek();
    const replies = ["", "not json", '{"ok":true}'];
    const fetchMock = vi.fn(async () => {
      const content = replies.shift() ?? "";
      return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), {
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(completeJson({ system: "s", user: "u" }, (raw) => raw)).rejects.toMatchObject({ code: "parse" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives short stages enough output room and says when a reply was cut off", async () => {
    useDeepseek();
    const bodies: { model: string; max_tokens: number }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '{"summary": "Eight days from Ha' }, finish_reason: "length" }], usage: { prompt_tokens: 1, completion_tokens: 8192 } }),
          { headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    await expect(completeJson({ system: "s", user: "u", model: "deepseek-chat", maxTokens: 1024 }, (raw) => raw)).rejects.toThrow(/cut off/);
    expect(bodies[0]).toMatchObject({ model: "deepseek-chat", max_tokens: 8192 });
    await completeJson({ system: "s", user: "u", model: "deepseek-reasoner", maxTokens: 6000 }, (raw) => raw).catch(() => {});
    expect(bodies.at(-1)?.max_tokens).toBe(32_000);
  });

  it("does not retry when the provider is out of credit", async () => {
    useDeepseek();
    const fetchMock = vi.fn(async () => new Response("{}", { status: 402 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(completeJson({ system: "s", user: "u" }, (raw) => raw)).rejects.toMatchObject({ code: "unavailable" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
