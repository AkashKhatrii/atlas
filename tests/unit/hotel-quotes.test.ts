import { describe, expect, it } from "vitest";
import { computeBudget } from "@/features/budget/compute";
import { pickTierRate, stayBlocks } from "@/features/budget/quotes";
import { listPlaces } from "@/features/destinations/catalog";
import { resolveStays } from "@/features/itineraries/stays";
import { tripWith } from "./fixtures";

const places = new Map(listPlaces().map((place) => [place.slug, place]));

describe("dated hotel quotes", () => {
  it("groups consecutive nights in the same town", () => {
    const trip = tripWith([["dubai"], ["dubai"], ["abu-dhabi"], ["abu-dhabi"]]);
    const stays = resolveStays(trip, (slug) => places.get(slug));
    const blocks = stayBlocks(trip, stays);
    expect(blocks.map((block) => [block.slug, block.nights, block.checkIn, block.checkOut])).toEqual([
      ["dubai", 2, "2027-06-14", "2027-06-16"],
      ["abu-dhabi", 1, "2027-06-16", "2027-06-17"],
    ]);
  });

  it("does not request stay dates when the trip is undated", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { startDate: null });
    expect(stayBlocks(trip, resolveStays(trip, (slug) => places.get(slug)))).toEqual([]);
  });

  it("picks different live rates for each tier", () => {
    const rates = [100, 200, 300, 400, 500];
    expect(pickTierRate(rates, "budget")).toBe(200);
    expect(pickTierRate(rates, "comfortable")).toBe(300);
    expect(pickTierRate(rates, "premium")).toBe(400);
  });

  it("uses a live quote instead of the city average, and a traveller price before that", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { travelers: 2 });
    const quote = {
      dayIndex: 0,
      nightly: 410,
      currency: "USD" as const,
      tax: "included" as const,
      reliability: "verified-live" as const,
      retrievedAt: "2026-12-25T00:00:00.000Z",
      sampleSize: 5,
    };
    const live = computeBudget({ trip, places, routes: new Map(), currency: "USD", hotelQuotes: [quote] });
    expect(live.expenses.find((expense) => expense.subcategory === "hotel")?.unitPrice).toBe(410);
    expect(live.expenses.find((expense) => expense.subcategory === "hotel")?.reliability).toBe("verified-live");
    expect(live.verifiedTotal).toBeGreaterThan(0);

    const entered = computeBudget({
      trip: { ...trip, budget: { hotelNightly: { "0": { amount: 275, currency: "USD" } } } },
      places,
      routes: new Map(),
      currency: "USD",
      hotelQuotes: [quote],
    });
    expect(entered.expenses.find((expense) => expense.subcategory === "hotel")?.unitPrice).toBe(275);
    expect(entered.categories.accommodation.planned).toBeCloseTo(275);
  });

  it("keeps the city average when no dated quote exists", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    expect(budget.expenses.find((expense) => expense.subcategory === "hotel")?.unitPrice).toBe(340);
    expect(budget.notes.join(" ")).toMatch(/not prices for these dates/);
  });
});
