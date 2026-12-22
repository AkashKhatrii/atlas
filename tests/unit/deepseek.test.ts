import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const ENV_KEYS = ["AI_PROVIDER", "DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "TRANSIT_PROVIDER"] as const;
const savedEnv = vi.hoisted(() => {
  const saved = Object.fromEntries(
    ["AI_PROVIDER", "DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "TRANSIT_PROVIDER"].map((k) => [k, process.env[k]]),
  );
  process.env.AI_PROVIDER = "deepseek";
  process.env.DEEPSEEK_API_KEY = "test-key";
  process.env.DEEPSEEK_MODEL = "deepseek-chat";
  process.env.TRANSIT_PROVIDER = "off";
  return saved;
});

// Test files can share a worker, and process.env with it.
afterAll(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

import { assistantEngine, runAssistant } from "@/features/ai/engine";
import { tripWith } from "./fixtures";

type Call = {
  url: string;
  headers: Record<string, string>;
  body: { model: string; messages: Record<string, unknown>[]; tools: unknown[] };
};

const reply = (message: Record<string, unknown>) =>
  new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: null, ...message } }] }), {
    headers: { "Content-Type": "application/json" },
  });

let calls: Call[];

beforeEach(() => {
  calls = [];
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("DeepSeek assistant", () => {
  it("is used when AI_PROVIDER is deepseek and its key is set", () => {
    expect(assistantEngine()).toBe("deepseek");
  });

  it("runs ATLAS tools through DeepSeek's chat completions API", async () => {
    const responses = [
      reply({
        reasoning_content: "I should look the place up.",
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "get_destination_details", arguments: '{"slug":"lauterbrunnen"}' } },
        ],
      }),
      reply({ content: "Lauterbrunnen is a valley village in the Bernese Oberland." }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
        return responses.shift()!;
      }),
    );

    const out = await runAssistant([{ role: "user", content: "Tell me about Lauterbrunnen" }], {
      trip: tripWith([["zurich"]]),
      currency: "CHF",
    });

    expect(out.engine).toBe("deepseek");
    expect(out.message).toMatch(/Lauterbrunnen/);
    expect(out.tools.map((t) => t.name)).toEqual(["get_destination_details"]);

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe("https://api.deepseek.com/chat/completions");
    expect(calls[0].headers.Authorization).toBe("Bearer test-key");
    expect(calls[0].body.model).toBe("deepseek-chat");
    expect(calls[0].body.tools.length).toBeGreaterThan(0);

    // The second request carries the assistant's tool call (with its reasoning) and the tool's real result.
    const [assistant, tool] = calls[1].body.messages.slice(-2);
    expect(assistant).toMatchObject({ role: "assistant", reasoning_content: "I should look the place up." });
    expect(tool).toMatchObject({ role: "tool", tool_call_id: "call_1" });
    expect(String(tool.content)).toMatch(/Lauterbrunnen/);
  });

  it("reports a rejected key without exposing it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response('{"error":{"message":"Authentication Fails"}}', { status: 401 })),
    );
    await expect(runAssistant([{ role: "user", content: "hi" }], { trip: null, currency: "CHF" })).rejects.toThrow(
      "The AI provider rejected the API key.",
    );
  });
});
