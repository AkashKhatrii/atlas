import { describe, expect, it } from "vitest";
import { computeBudget, overnightPlace } from "@/features/budget/compute";
import { listPlaces } from "@/features/destinations/catalog";
import { addExpense, deriveLegs, legRequestId } from "@/features/itineraries/operations";
import type { RouteResult } from "@/features/routing/types";
import { convert } from "@/lib/money";
import type { PriceInfo } from "@/types/domain";
import { tripWith } from "./fixtures";

const places = new Map(listPlaces().map((p) => [p.slug, p]));

function route(fromSlug: string, toSlug: string, price: { fare?: PriceInfo; estimate?: PriceInfo }): RouteResult {
  return {
    requestId: "",
    fromSlug,
    toSlug,
    mode: "transit",
    distanceKm: 50,
    durationMin: 60,
    geometry: [],
    fare: price.fare ?? null,
    costEstimate: price.estimate ?? null,
    provider: { id: "test", name: "Test", attribution: "" },
    verification: "live",
    fetchedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    notes: [],
  };
}

const chf = (amount: number, confidence: PriceInfo["confidence"]): PriceInfo => ({ label: "Fare", amount, currency: "CHF", confidence });

describe("computeBudget", () => {
  it("is empty for a trip without stops", () => {
    const budget = computeBudget({ trip: tripWith([[], []]), places, routes: new Map(), currency: "CHF" });
    expect(budget.total).toBe(0);
    expect(budget.nights).toBe(1);
  });

  it("prices one night fewer than days and labels every computed line an estimate", () => {
    const trip = tripWith([["zurich"], ["lucerne"], ["interlaken"]]);
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "CHF" });
    expect(budget.categories.accommodation.lines).toHaveLength(2);
    expect(budget.categories.food.lines).toHaveLength(3);
    for (const c of ["accommodation", "food"] as const) {
      expect(budget.categories[c].lines.every((l) => l.confidence === "estimate")).toBe(true);
      expect(budget.categories[c].verified).toBe(0);
    }
    expect(budget.verifiedTotal).toBe(0);
    expect(budget.pendingRoutes).toBe(2);
  });

  it("keeps verified fares, estimates and user entries in separate totals", () => {
    let trip = tripWith([["zurich", "lucerne", "interlaken"]], { travelers: 2 });
    trip = addExpense(trip, { category: "food", label: "Fondue", amount: 80, currency: "CHF", paid: true });
    trip = addExpense(trip, { category: "activities", label: "Paragliding", amount: 200, currency: "CHF", paid: false });
    const [a, b] = deriveLegs(trip);
    const routes = new Map([
      [legRequestId(a), route("zurich", "lucerne", { fare: chf(30, "verified") })],
      [legRequestId(b), route("lucerne", "interlaken", { estimate: chf(20, "estimate") })],
    ]);
    const budget = computeBudget({ trip, places, routes, currency: "CHF" });
    const transport = budget.categories.transport;
    expect(transport.verified).toBe(60);
    expect(transport.estimated).toBe(40);
    expect(budget.userTotal).toBe(280);
    expect(budget.paidTotal).toBe(80);
    expect(budget.total).toBeCloseTo(budget.verifiedTotal + budget.estimatedTotal + budget.userTotal);
    expect(budget.pendingRoutes).toBe(0);
  });

  it("scales estimates with travel style", () => {
    const trip = tripWith([["zurich"], ["zurich"]]);
    const mid = computeBudget({ trip, places, routes: new Map(), currency: "CHF", style: "mid" });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "CHF", style: "budget" });
    // Zurich catalogue costs are ranges: budget uses the low end, not a flat percentage of the mid total.
    expect(budget.categories.accommodation.planned).toBeLessThan(mid.categories.accommodation.planned);
    expect(budget.categories.food.planned).toBeLessThan(mid.categories.food.planned);
    expect(budget.estimatedTotal).not.toBeCloseTo(mid.estimatedTotal * 0.7);
  });

  it("converts to the display currency and says so", () => {
    const trip = tripWith([["zurich"], ["zurich"]]);
    const inChf = computeBudget({ trip, places, routes: new Map(), currency: "CHF" });
    const inEur = computeBudget({ trip, places, routes: new Map(), currency: "EUR" });
    expect(inEur.total).toBeCloseTo(convert(inChf.total, "CHF", "EUR"));
    expect(inEur.notes.join(" ")).toMatch(/Xe mid-market/);
  });

  it("prices a Dubai night from Dubai's own averages, not the UAE-wide baseline", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { travelers: 3 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD", style: "mid" });
    // 3 travellers need 2 rooms. Dubai: $340 room, $96 food per person (Budget Your Trip, 18 Dec 2026).
    expect(budget.categories.accommodation.planned).toBeCloseTo(340 * 2);
    expect(budget.categories.food.planned).toBeCloseTo(96 * 3 * 2);
    expect(budget.notes.join(" ")).not.toMatch(/country-level/);
  });

  it("bases overnight costs on the destination, not its attractions", () => {
    const trip = tripWith([["lucerne", "chapel-bridge"]]);
    expect(overnightPlace(trip, 0, places)?.slug).toBe("lucerne");
    const attractionOnly = tripWith([["chapel-bridge"]]);
    expect(overnightPlace(attractionOnly, 0, places)?.slug).toBe("lucerne");
  });

  it("treats a routed leg without a fare as unknown transport, not a free journey", () => {
    const trip = tripWith([["zurich", "lucerne"]]);
    const [leg] = deriveLegs(trip);
    const routes = new Map([[legRequestId(leg), route("zurich", "lucerne", {})]]);
    const budget = computeBudget({ trip, places, routes, currency: "CHF" });
    expect(budget.categories.transport.planned).toBe(0);
    expect(budget.unknownCosts.some((item) => item.includes("transport"))).toBe(true);
    expect(budget.incomplete).toBe(true);
  });

  it("estimates accommodation and food for UAE and other curated countries via country baselines", () => {
    const uae = tripWith([["dubai"], ["dubai"], ["dubai"], ["dubai"], ["dubai"], ["dubai"]], { travelers: 2 });
    const budget = computeBudget({ trip: uae, places, routes: new Map(), currency: "USD" });
    expect(budget.categories.accommodation.lines).toHaveLength(5);
    expect(budget.categories.food.lines).toHaveLength(6);
    expect(budget.categories.accommodation.planned).toBeGreaterThan(800);
    expect(budget.categories.food.planned).toBeGreaterThan(600);
    expect(budget.total).toBeGreaterThan(1500);
    expect(budget.categories.accommodation.planned).toBeCloseTo(340 * 5);
  });

  it("prices local transport and sightseeing per day from the country averages", () => {
    const trip = tripWith([["dubai"], ["dubai"], ["dubai"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    expect(budget.categories.transport.lines.filter((l) => l.label.includes("local transport"))).toHaveLength(3);
    expect(budget.categories.activities.lines.filter((l) => l.label.includes("sightseeing"))).toHaveLength(3);
    expect(budget.categories.transport.planned).toBeGreaterThan(0);
    expect(budget.categories.activities.planned).toBeGreaterThan(0);
    expect(budget.categories.transport.lines.every((l) => l.confidence === "estimate")).toBe(true);
  });

  it("skips the sightseeing average on days with a priced admission", () => {
    expect(places.get("burj-khalifa")?.admission.some((a) => a.amount > 0)).toBe(true);
    const trip = tripWith([["burj-khalifa"], ["dubai"]], { travelers: 1 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    const labels = budget.categories.activities.lines.map((l) => l.label);
    expect(labels.some((l) => l.startsWith("Day 1 ·"))).toBe(false);
    expect(labels.some((l) => l.startsWith("Day 2 ·"))).toBe(true);
  });

  it("leaves an unpriced intercity leg unknown but covers a short local hop with the daily average", () => {
    const intercity = tripWith([["dubai", "abu-dhabi"]], { travelers: 1 });
    const [legA] = deriveLegs(intercity);
    const unpriced = new Map([[legRequestId(legA), route("dubai", "abu-dhabi", {})]]);
    const a = computeBudget({ trip: intercity, places, routes: unpriced, currency: "USD" });
    expect(a.unknownCosts.some((c) => c.includes("Dubai → Abu Dhabi transport"))).toBe(true);

    const local = tripWith([["dubai", "al-shindagha"]], { travelers: 1 });
    const [legB] = deriveLegs(local);
    const short = new Map([[legRequestId(legB), route("dubai", "al-shindagha", {})]]);
    const b = computeBudget({ trip: local, places, routes: short, currency: "USD" });
    expect(b.unknownCosts.some((c) => c.includes("transport"))).toBe(false);
  });
});
