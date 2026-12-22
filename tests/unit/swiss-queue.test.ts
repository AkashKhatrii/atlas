import { describe, expect, it, vi } from "vitest";
import type { RouteRequest } from "@/features/routing/types";
import { swissTransitProvider } from "@/lib/providers/routing/swiss-transit";

const req = {
  from: { slug: "lucerne", name: "Lucerne", coordinates: { lng: 8.31, lat: 47.05 }, countryCode: "CH", transitStop: "Luzern" },
  to: { slug: "interlaken", name: "Interlaken", coordinates: { lng: 7.86, lat: 46.69 }, countryCode: "CH", transitStop: "Interlaken Ost" },
  mode: "transit",
  date: null,
} as RouteRequest;

describe("Swiss timetable request queue", () => {
  it("doesn't get stuck after requests time out while waiting for a slot", async () => {
    // The service never answers: every request ends by its own time limit, some while still queued.
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal!.reason))),
      ),
    );
    const timedOut = Array.from({ length: 6 }, () => swissTransitProvider.route(req, AbortSignal.timeout(120)));
    await Promise.allSettled(timedOut);

    // Once it answers again, a new request gets through instead of waiting forever for a leaked slot.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ connections: [] }), { status: 200 })),
    );
    await expect(swissTransitProvider.route(req, AbortSignal.timeout(5000))).rejects.toThrow("No public transport connection found");
  }, 10_000);
});
