import { beforeEach, describe, expect, it, vi } from "vitest";

// These tests cover the offline assistant, whatever keys the environment has.
vi.hoisted(() => {
  process.env.AI_PROVIDER = "offline";
});
import { runAssistant } from "@/features/ai/engine";
import { getRoute, toRoutePoint } from "@/features/routing/service";
import { demoRoutingProvider } from "@/lib/providers/routing/demo";
import { tripWith } from "./fixtures";

// No network in unit tests: every live provider fails, so the demo fallback is exercised.
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Promise.reject(new Error("network disabled in tests"))),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

const point = async (slug: string) => {
  const p = await toRoutePoint(slug);
  if (!p) throw new Error(`unknown ${slug}`);
  return p;
};

describe("routing service", () => {
  it("labels demo routes and never attaches a fare", async () => {
    const route = await demoRoutingProvider.route({ from: await point("zurich"), to: await point("bern"), mode: "driving" });
    expect(route.verification).toBe("demo");
    expect(route.fare).toBeNull();
    expect(route.notes?.join(" ")).toMatch(/Not real directions/);
  });

  it("falls back to a short-lived, clearly labelled demo route when live routing fails", async () => {
    const before = Date.now();
    const route = await getRoute({ from: await point("zurich"), to: await point("lucerne"), mode: "transit", date: "2027-06-14" });
    expect(route.verification).toBe("demo");
    expect(route.notes.join(" ")).toMatch(/Live routing unavailable/);
    expect(route.costEstimate?.confidence).toBe("estimate");
    expect(new Date(route.expiresAt).getTime() - before).toBeLessThanOrEqual(5 * 60_000 + 1000);
  });

  it("answers very short transit hops on foot", async () => {
    const route = await getRoute({ from: await point("lucerne"), to: await point("chapel-bridge"), mode: "transit", date: null });
    expect(route.mode).toBe("walking");
    expect(route.notes[0]).toMatch(/apart, so the route is shown on foot/);
    expect(route.costEstimate).toBeNull();
  });

  it("de-duplicates identical in-flight requests", async () => {
    const req = { from: await point("bern"), to: await point("basel"), mode: "walking" as const, date: null };
    const [a, b] = await Promise.all([getRoute(req), getRoute(req)]);
    expect(a).toBe(b);
  });
});

describe("offline assistant", () => {
  const ctx = {
    trip: tripWith([
      ["zurich", "interlaken"],
      ["lucerne", "grindelwald"],
    ]),
    currency: "CHF" as const,
  };
  const ask = (content: string, trip = ctx.trip) => runAssistant([{ role: "user", content }], { ...ctx, trip });

  it("searches the catalogue by category and proximity", async () => {
    const reply = await ask("Find lakes near Interlaken");
    expect(reply.engine).toBe("offline");
    expect(reply.tools.map((t) => t.name)).toContain("search_destinations");
    expect(reply.message).toMatch(/Lake Brienz|Lake Thun/);
  });

  it("proposes adding a place but never changes the trip itself", async () => {
    const before = structuredClone(ctx.trip);
    const reply = await ask("Add Lake Oeschinen to day 2");
    expect(reply.proposals).toEqual([expect.objectContaining({ type: "add_stop", placeSlug: "lake-oeschinen", dayIndex: 1 })]);
    expect(ctx.trip).toEqual(before);
  });

  it("proposes a shorter order when the itinerary zig-zags", async () => {
    const reply = await ask("Optimise my itinerary order");
    const proposal = reply.proposals[0];
    expect(proposal?.type).toBe("reorder");
    if (proposal?.type === "reorder") expect(proposal.afterKm).toBeLessThan(proposal.beforeKm);
  });

  it("states that opening hours are not available instead of inventing them", async () => {
    const reply = await ask("Tell me about Lauterbrunnen");
    const details = reply.tools.find((t) => t.name === "get_destination_details");
    expect(details).toBeDefined();
    expect(reply.message).not.toMatch(/\b\d{1,2}:\d{2}\b/);
  });

  it("marks routes from the demo fallback as demo", async () => {
    const reply = await ask("How long is Zurich to Zermatt by train?");
    expect(reply.tools.map((t) => t.name)).toContain("get_route");
    expect(reply.message).toMatch(/demo/i);
  });
});
