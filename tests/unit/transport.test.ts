import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPlace } from "@/features/destinations/catalog";
import { estimateTravel } from "@/features/planning/travel";
import { getRoute, toRoutePoint } from "@/features/routing/service";
import { estimateJourney } from "@/features/transport/estimate";
import { summarizeTravel } from "@/features/transport/totals";
import type { Journey } from "@/features/transport/types";

const place = (slug: string) => {
  const p = getPlace(slug);
  if (!p) throw new Error(`unknown ${slug}`);
  return p;
};
const transit = (a: string, b: string) => estimateJourney(place(a), place(b), "transit");
const sumOfParts = (j: Journey) => j.onboardMin + j.accessMin + j.transferMin + j.bufferMin;

describe("intercity transport estimates (Italy regression)", () => {
  // Reference: Frecciarossa/Italo Roma Termini–Firenze SMN ~1h31–1h40, Firenze SMN–Venezia S. Lucia ~2h05–2h15,
  // regional Firenze SMN–Pisa Centrale ~0h50–1h20. Door to door adds station access and boarding.
  it("Rome → Florence is a high-speed train, about 1.5 h on board and well under 3 h door to door", () => {
    const j = transit("rome", "florence");
    expect(j.mode).toBe("high-speed-rail");
    expect(j.onboardMin).toBeGreaterThanOrEqual(80);
    expect(j.onboardMin).toBeLessThanOrEqual(110);
    expect(j.totalMin).toBeLessThanOrEqual(150);
  });

  it("Florence → Venice is a high-speed train, about 2 h on board and under 3 h door to door", () => {
    const j = transit("florence", "venice");
    expect(j.mode).toBe("high-speed-rail");
    expect(j.onboardMin).toBeGreaterThanOrEqual(110);
    expect(j.onboardMin).toBeLessThanOrEqual(145);
    expect(j.totalMin).toBeLessThanOrEqual(180);
  });

  it("Florence → Pisa is a regional train of about an hour, not 1h53", () => {
    const j = transit("florence", "pisa");
    expect(j.mode).toBe("regional-rail");
    expect(j.onboardMin).toBeGreaterThanOrEqual(45);
    expect(j.onboardMin).toBeLessThanOrEqual(80);
    expect(j.totalMin).toBeLessThanOrEqual(95);
  });

  it("no intercity leg of the Italy benchmark is anywhere near the old 5-6 hour figures", () => {
    for (const [a, b] of [
      ["rome", "florence"],
      ["florence", "venice"],
      ["florence", "pisa"],
    ]) {
      expect(transit(a, b).totalMin).toBeLessThan(180);
    }
  });

  it("Venice → Rome (direct high-speed, ~3h45–4h on board) is long but realistic", () => {
    const j = transit("venice", "rome");
    expect(j.mode).toBe("high-speed-rail");
    expect(j.onboardMin).toBeGreaterThanOrEqual(200);
    expect(j.onboardMin).toBeLessThanOrEqual(250);
  });

  it("rail onboard speeds are rail speeds, not road speeds", () => {
    for (const [a, b] of [
      ["rome", "florence"],
      ["florence", "venice"],
      ["paris", "london"],
      ["madrid", "barcelona"],
    ]) {
      const j = transit(a, b);
      expect(j.mode).toBe("high-speed-rail");
      const kmh = j.distanceKm / (j.onboardMin / 60);
      expect(kmh).toBeGreaterThan(100);
    }
  });
});

describe("journey model", () => {
  it("door-to-door is always the sum of its parts, and of its segments", () => {
    for (const [a, b] of [
      ["rome", "florence"],
      ["florence", "pisa"],
      ["venice", "burano"],
      ["zurich", "lucerne"],
      ["colosseum", "roman-forum"],
      ["dubai-mall", "dubai-marina"],
    ]) {
      const j = transit(a, b);
      expect(j.totalMin).toBe(sumOfParts(j));
      expect(j.segments.reduce((s, seg) => s + seg.minutes, 0)).toBe(j.totalMin);
      expect(j.basis).toBe("estimated");
    }
  });

  it("classifies modes: walking next door, water bus in the lagoon", () => {
    expect(transit("colosseum", "roman-forum").mode).toBe("walk");
    expect(transit("venice", "burano").mode).toBe("ferry");
  });

  it("the planner's travel estimate uses the same journey", () => {
    const estimate = estimateTravel(place("rome"), place("florence"), "transit");
    expect(estimate.durationMin).toBe(estimate.journey!.totalMin);
    expect(estimate.journey).toEqual(transit("rome", "florence"));
  });

  it("totals separate onboard time from door to door and count pending legs", () => {
    const a = transit("rome", "florence");
    const b = transit("florence", "pisa");
    const summary = summarizeTravel([
      { durationMin: a.totalMin, distanceKm: a.distanceKm, journey: a },
      { durationMin: b.totalMin, distanceKm: b.distanceKm, journey: b },
      null,
    ]);
    expect(summary.totalMin).toBe(a.totalMin + b.totalMin);
    expect(summary.onboardMin).toBe(a.onboardMin + b.onboardMin);
    expect(summary.onboardMin + summary.accessMin + summary.transferMin + summary.bufferMin).toBe(summary.totalMin);
    expect(summary.pendingLegs).toBe(1);
  });
});

describe("routing fallback (no live providers)", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("network disabled in tests"))),
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("answers with the canonical estimate, labelled as an estimate and never as live", async () => {
    const [from, to] = await Promise.all([toRoutePoint("rome"), toRoutePoint("florence")]);
    const route = await getRoute({ from: from!, to: to!, mode: "transit", date: "2027-05-10" });
    expect(route.verification).toBe("demo");
    expect(route.basis).toBe("estimated");
    expect(route.journey?.mode).toBe("high-speed-rail");
    expect(route.durationMin).toBe(route.journey!.totalMin);
    expect(route.durationMin).toBe(transit("rome", "florence").totalMin);
  });
});
