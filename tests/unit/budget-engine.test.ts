import { describe, expect, it } from "vitest";
import { computeBudget } from "@/features/budget/compute";
import { listPlaces } from "@/features/destinations/catalog";
import { convert, exchangeRate } from "@/lib/money";
import type { Place } from "@/types/domain";
import { tripWith } from "./fixtures";

const places = new Map(listPlaces().map((p) => [p.slug, p]));

function reconcile(budget: ReturnType<typeof computeBudget>) {
  const categorySum = Object.values(budget.categories).reduce((sum, c) => sum + c.planned, 0);
  expect(categorySum + budget.contingency).toBeCloseTo(budget.total, 1);
  for (const cat of Object.values(budget.categories)) {
    expect(cat.lines.reduce((sum, l) => sum + l.amount, 0)).toBeCloseTo(cat.planned, 1);
  }
}

describe("budget engine", () => {
  it("puts two travellers in one room and prices the room once", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    const night = budget.expenses.find((e) => e.subcategory === "hotel");
    expect(night?.quantity).toBe(1);
    expect(night?.unit).toBe("room");
    expect(night?.originalAmount).toBe(340);
    reconcile(budget);
  });

  it("books three rooms for five travellers", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { travelers: 5 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    expect(budget.rooms).toBe(3);
    expect(budget.expenses.find((e) => e.subcategory === "hotel")?.originalAmount).toBe(340 * 3);
    reconcile(budget);
  });

  it("charges one hotel night fewer than trip days", () => {
    const short = computeBudget({ trip: tripWith([["dubai"], ["dubai"]], { travelers: 2 }), places, routes: new Map(), currency: "USD" });
    const long = computeBudget({ trip: tripWith([["dubai"], ["dubai"], ["dubai"], ["dubai"]], { travelers: 2 }), places, routes: new Map(), currency: "USD" });
    expect(short.expenses.filter((e) => e.subcategory === "hotel")).toHaveLength(1);
    expect(long.expenses.filter((e) => e.subcategory === "hotel")).toHaveLength(3);
  });

  it("records a free attraction as free, not as a missing price", () => {
    const trip = tripWith([["dubai-fountain"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    const line = budget.expenses.find((e) => e.label.startsWith("Dubai Fountain"));
    expect(line?.unit).toBe("free");
    expect(line?.amount).toBe(0);
    expect(budget.unknownCosts.some((c) => c.includes("Dubai Fountain"))).toBe(false);
  });

  it("keeps an unknown admission out of the total", () => {
    const trip = tripWith([["atlantis-the-palm"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    const line = budget.expenses.find((e) => e.label.includes("Atlantis"));
    expect(line?.amount).toBeNull();
    expect(line?.reliability).toBe("unknown");
    expect(budget.unknownCosts.some((c) => c.includes("Atlantis"))).toBe(true);
    expect(budget.categories.attractions.planned).toBe(0);
    expect(budget.fullyVerified).toBe(false);
  });

  it("multiplies a per-person ticket by travellers and a per-vehicle ticket once", () => {
    const burj = places.get("burj-khalifa")!;
    const vehicle: Place = { ...burj, slug: "vehicle-ticket", admissionUnit: "vehicle", admission: [{ ...burj.admission[0], amount: 100, amountMax: undefined }] };
    const map = new Map(places);
    map.set(vehicle.slug, vehicle);
    const person = computeBudget({ trip: tripWith([["burj-khalifa"]], { travelers: 3 }), places: map, routes: new Map(), currency: "AED" });
    const car = computeBudget({ trip: tripWith([["vehicle-ticket"]], { travelers: 3 }), places: map, routes: new Map(), currency: "AED" });
    expect(person.expenses.find((e) => e.subcategory === "admission")?.quantity).toBe(3);
    expect(car.expenses.find((e) => e.subcategory === "admission")?.quantity).toBe(1);
    expect(car.expenses.find((e) => e.subcategory === "admission")?.originalAmount).toBe(100);
  });

  it("does not invent a breakfast deduction when breakfast is not recorded", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    expect(budget.expenses.some((e) => e.subcategory === "breakfast")).toBe(false);
    expect(budget.notes.join(" ")).toMatch(/breakfast is not deducted/);
    expect(budget.categories.food.planned).toBeCloseTo(96 * 2 * 2);
  });

  it("keeps each price in its source currency and converts only for the total", () => {
    const trip = tripWith([["dubai", "burj-khalifa"], ["dubai"]], { travelers: 1 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "INR" });
    const hotel = budget.expenses.find((e) => e.subcategory === "hotel")!;
    const ticket = budget.expenses.find((e) => e.label.startsWith("Burj Khalifa"))!;
    expect(hotel.originalCurrency).toBe("USD");
    expect(ticket.originalCurrency).toBe("AED");
    expect(hotel.amount).toBeCloseTo(convert(hotel.originalAmount!, "USD", "INR"), 1);
    expect(ticket.amount).toBeCloseTo(convert(ticket.originalAmount!, "AED", "INR"), 1);
    expect(hotel.rateDate).toBe(budget.rateDate);
    reconcile(budget);
  });

  it("leaves optional stops out of the mandatory total", () => {
    const trip = tripWith([["burj-khalifa"], ["dubai"]], { travelers: 2 });
    const stopId = trip.days[0].stops[0].id;
    const included = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    const optional = computeBudget({ trip: { ...trip, budget: { optionalStopIds: [stopId] } }, places, routes: new Map(), currency: "USD" });
    const ticket = included.expenses.find((e) => e.label.startsWith("Burj Khalifa"))!;
    expect(optional.optionalTotal).toBeCloseTo(ticket.amount!);
    expect(optional.total).toBeCloseTo(included.total - ticket.amount!, 1);
  });

  it("reports partial prices without treating the gaps as free", () => {
    const trip = tripWith([["dubai", "burj-khalifa", "atlantis-the-palm"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    expect(budget.completeness).toBeLessThan(100);
    expect(budget.estimatedSubtotal).toBe(0);
    expect(budget.knownSubtotal).toBeGreaterThan(0);
    expect(budget.total).toBeGreaterThan(0);
    expect(budget.incomplete).toBe(true);
    expect(budget.fullyVerified).toBe(false);
  });

  it("records included hotel breakfast without inventing a deduction", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { travelers: 2 });
    const plain = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    const included = computeBudget({ trip: { ...trip, budget: { breakfastIncluded: true } }, places, routes: new Map(), currency: "USD" });
    expect(included.expenses.find((e) => e.subcategory === "breakfast")?.amount).toBe(0);
    expect(included.categories.food.planned).toBeCloseTo(plain.categories.food.planned);
  });

  it("leaves a trip with no cost data unpriced rather than zero", () => {
    const trip = tripWith([["not-a-real-place"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    expect(budget.total).toBe(0);
    expect(budget.incomplete).toBe(true);
    expect(budget.unknownCosts.length).toBeGreaterThan(0);
  });

  it("converts with the dated rate and rounds category totals to the trip total", () => {
    expect(exchangeRate("USD", "USD")).toBe(1);
    const trip = tripWith([["dubai"], ["abu-dhabi"], ["abu-dhabi"]], { travelers: 3 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "INR" });
    expect(budget.rateDate).toBe("2026-12-24");
    reconcile(budget);
  });

  it("uses published Dubai tiers instead of scaling the comfortable total", () => {
    const trip = tripWith([["dubai"], ["dubai"]], { travelers: 2 });
    const budget = computeBudget({ trip, places, routes: new Map(), currency: "USD" });
    const comfortable = budget.scenarios.find((s) => s.tier === "comfortable")!;
    const cheap = budget.scenarios.find((s) => s.tier === "budget")!;
    expect(cheap.total).not.toBeNull();
    expect(cheap.total).not.toBeCloseTo(comfortable.total! * 0.7);
    const night = computeBudget({ trip: { ...trip, budget: { tier: "budget" } }, places, routes: new Map(), currency: "USD" });
    expect(night.expenses.find((e) => e.subcategory === "hotel")?.unitPrice).toBe(130);
  });
});
