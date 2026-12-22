import { COUNTRY_COSTS } from "@/data/catalog/country-costs";
import { costUnit } from "@/features/routing/cost";
import type { RouteResult } from "@/features/routing/types";
import { resolveStays, suggestedStay } from "@/features/itineraries/stays";
import type { BudgetCategory, NightStay, Trip } from "@/features/itineraries/types";
import { deriveLegs, legRequestId, roomsFor } from "@/features/itineraries/operations";
import { haversineKm } from "@/lib/geo";
import { convert, FX_AS_OF, midpoint } from "@/lib/money";
import type { CurrencyCode, Place } from "@/types/domain";

export type BudgetStyle = "budget" | "mid" | "premium";

/** Legs shorter than this, inside one country, are local trips covered by the daily transport average. */
const LOCAL_HOP_KM = 30;
const STYLE_FACTOR: Record<BudgetStyle, number> = { budget: 0.7, mid: 1, premium: 1.6 };

export interface BudgetLine {
  label: string;
  amount: number;
  confidence: "verified" | "estimate" | "user";
  detail?: string;
}

export interface CategoryBudget {
  category: BudgetCategory;
  /** Estimated + verified planned costs. */
  planned: number;
  verified: number;
  estimated: number;
  /** User-entered expenses (planned or paid). */
  user: number;
  paid: number;
  lines: BudgetLine[];
}

export interface BudgetSummary {
  currency: CurrencyCode;
  travelers: number;
  nights: number;
  days: number;
  categories: Record<BudgetCategory, CategoryBudget>;
  /** Planned total = estimates + verified + user entries (user entries replace nothing automatically). */
  total: number;
  perPerson: number;
  verifiedTotal: number;
  estimatedTotal: number;
  userTotal: number;
  paidTotal: number;
  pendingRoutes: number;
  notes: string[];
  incomplete: boolean;
  unknownCosts: string[];
}

const emptyCategory = (category: BudgetCategory): CategoryBudget => ({
  category,
  planned: 0,
  verified: 0,
  estimated: 0,
  user: 0,
  paid: 0,
  lines: [],
});

/** Where a day ends: the night's stay, or for the last day the town the trip ends in. */
export function overnightPlace(
  trip: Trip,
  dayIndex: number,
  places: Map<string, Place>,
  stays: (NightStay | null)[] = resolveStays(trip, (s) => places.get(s)),
): Place | undefined {
  const slug = stays[dayIndex]?.slug ?? suggestedStay(trip, dayIndex, (s) => places.get(s));
  return slug ? places.get(slug) : undefined;
}

export function computeBudget(args: {
  trip: Trip;
  places: Map<string, Place>;
  routes: Map<string, RouteResult>;
  currency: CurrencyCode;
  style?: BudgetStyle;
  /** Stays as routed by the caller, so budget legs match the routes it fetched. */
  stays?: (NightStay | null)[];
}): BudgetSummary {
  const { trip, places, routes, currency, style = "mid" } = args;
  const stays = args.stays ?? resolveStays(trip, (s) => places.get(s));
  const factor = STYLE_FACTOR[style];
  const travelers = trip.travelers;
  const rooms = roomsFor(trip);
  const cats = Object.fromEntries(
    (["transport", "accommodation", "food", "attractions", "activities", "misc"] as BudgetCategory[]).map((c) => [c, emptyCategory(c)]),
  ) as Record<BudgetCategory, CategoryBudget>;
  const notes: string[] = [];
  const unknownCosts: string[] = [];
  const add = (cat: BudgetCategory, line: BudgetLine) => {
    const c = cats[cat];
    c.lines.push(line);
    if (line.confidence === "verified") c.verified += line.amount;
    else if (line.confidence === "estimate") c.estimated += line.amount;
  };

  const days = trip.days.length;
  const nights = Math.max(0, days - 1);
  const hasStops = trip.days.some((d) => d.stops.length);

  // Accommodation & food, per day, priced at the overnight base.
  const baselineSources = new Set<string>();
  const unpricedDays: number[] = [];
  const allSwiss = [...places.values()].every((p) => p.countryCode === "CH");
  if (hasStops) {
    for (let i = 0; i < days; i++) {
      const base = overnightPlace(trip, i, places, stays);
      const baseline = base ? COUNTRY_COSTS[base.countryCode] : allSwiss ? COUNTRY_COSTS.CH : undefined;
      if (!base?.costs && !baseline) {
        unpricedDays.push(i + 1);
        unknownCosts.push(`Day ${i + 1} accommodation and food`);
        continue;
      }
      if (!base?.costs && baseline) baselineSources.add(`${baseline.source} (${baseline.asOf})`);
      const lodgingAmount = base?.costs
        ? convert(midpoint(base.costs.lodgingPerNight) * factor * rooms, base.costs.lodgingPerNight.currency, currency)
        : convert(baseline!.lodging * factor * rooms, baseline!.currency, currency);
      const foodAmount = base?.costs
        ? convert(midpoint(base.costs.foodPerDay) * factor * travelers, base.costs.foodPerDay.currency, currency)
        : convert(baseline!.food * factor * travelers, baseline!.currency, currency);
      if (i < nights) {
        add("accommodation", {
          label: `Night ${i + 1}${base ? ` · ${base.name}` : ""}`,
          amount: lodgingAmount,
          confidence: "estimate",
          detail: `${rooms} room${rooms > 1 ? "s" : ""} for ${travelers}`,
        });
      }
      add("food", {
        label: `Day ${i + 1}${base ? ` · ${base.name}` : ""}`,
        amount: foodAmount,
        confidence: "estimate",
        detail: `${travelers} traveller${travelers > 1 ? "s" : ""}`,
      });

      // Local transport and sightseeing: country reference averages per person per day.
      // Sightseeing is skipped on days where a stop has a priced admission, so tickets are not counted twice.
      const country = base ? COUNTRY_COSTS[base.countryCode] : undefined;
      if (country?.localTransport !== undefined) {
        baselineSources.add(`${country.source} (${country.asOf})`);
        add("transport", {
          label: `Day ${i + 1} · local transport`,
          amount: convert(country.localTransport * factor * travelers, country.currency, currency),
          confidence: "estimate",
          detail: `${travelers} traveller${travelers > 1 ? "s" : ""} · reference average`,
        });
      }
      const dayHasPricedAdmission = (trip.days[i]?.stops ?? []).some((s) =>
        places.get(s.placeSlug)?.admission.some((a) => a.amount > 0),
      );
      if (country?.sightseeing !== undefined && !dayHasPricedAdmission) {
        baselineSources.add(`${country.source} (${country.asOf})`);
        add("activities", {
          label: `Day ${i + 1} · sightseeing & activities`,
          amount: convert(country.sightseeing * factor * travelers, country.currency, currency),
          confidence: "estimate",
          detail: `${travelers} traveller${travelers > 1 ? "s" : ""} · reference average`,
        });
      }
    }
  }
  if (baselineSources.size) {
    notes.push(`Some days use a country-level reference average (${[...baselineSources].join(", ")}).`);
  }
  if (nights > 0 && travelers > rooms * 2)
    notes.push(
      `Lodging is priced per double room. With ${travelers} people in ${rooms} room${rooms > 1 ? "s" : ""}, a triple or family room, or an extra bed, usually costs more than shown.`,
    );
  if (unpricedDays.length) {
    notes.push(
      `No accommodation or food guidance for day${unpricedDays.length > 1 ? "s" : ""} ${unpricedDays.join(", ")}. Add your own expenses to include them.`,
    );
  }

  // Attractions: admission guidance per person.
  for (const slug of new Set(trip.days.flatMap((d) => d.stops.map((s) => s.placeSlug)))) {
    const p = places.get(slug);
    if (!p) continue;
    const paidAdmission = p.admission.find((a) => a.amount > 0);
    const freeAdmission = p.admission.find((a) => a.amount === 0 && !a.amountMax);
    if (!paidAdmission) {
      if (p.costCategory === "free" || freeAdmission) continue;
      if (p.kind === "attraction" || p.costCategory === "unknown" || p.costCategory === "paid") {
        unknownCosts.push(`${p.name} admission`);
      }
      continue;
    }
    add("attractions", {
      label: `${p.name} — ${paidAdmission.label}`,
      amount: convert(midpoint(paidAdmission), paidAdmission.currency, currency) * travelers,
      confidence: paidAdmission.confidence === "verified" ? "verified" : "estimate",
      detail: `${travelers} × admission`,
    });
  }

  // Transport: verified fares when the provider returned one, otherwise per-km estimates.
  let pendingRoutes = 0;
  for (const leg of deriveLegs(trip, stays)) {
    const route = routes.get(legRequestId(leg));
    const from = places.get(leg.fromSlug)?.name ?? leg.fromSlug;
    const to = places.get(leg.toSlug)?.name ?? leg.toSlug;
    if (!route) {
      pendingRoutes++;
      continue;
    }
    const multiplier = costUnit(leg.mode) === "person" ? travelers : 1;
    const price = route.fare ?? route.costEstimate;
    if (!price) {
      // A short hop inside a country with a local-transport average is covered by that day's average.
      const a = places.get(leg.fromSlug);
      const b = places.get(leg.toSlug);
      const local =
        a && b && a.countryCode === b.countryCode && haversineKm(a.coordinates, b.coordinates) < LOCAL_HOP_KM
          ? COUNTRY_COSTS[a.countryCode]?.localTransport !== undefined
          : false;
      if (!local) unknownCosts.push(`${from} → ${to} transport`);
      continue;
    }
    add("transport", {
      label: `${from} → ${to}`,
      amount: convert(price.amount, price.currency, currency) * multiplier,
      confidence: price.confidence === "verified" ? "verified" : "estimate",
      detail: route.verification === "demo" ? "Based on demo distance" : price.label,
    });
  }

  // User-entered expenses.
  for (const e of trip.expenses) {
    const amount = convert(e.amount, e.currency, currency);
    cats[e.category].lines.push({ label: e.label, amount, confidence: "user", detail: e.paid ? "Paid" : "Planned" });
    cats[e.category].user += amount;
    if (e.paid) cats[e.category].paid += amount;
  }

  let verifiedTotal = 0,
    estimatedTotal = 0,
    userTotal = 0,
    paidTotal = 0;
  for (const c of Object.values(cats)) {
    c.planned = c.verified + c.estimated + c.user;
    verifiedTotal += c.verified;
    estimatedTotal += c.estimated;
    userTotal += c.user;
    paidTotal += c.paid;
  }
  const total = verifiedTotal + estimatedTotal + userTotal;
  if (currency !== "CHF") notes.push(`Amounts converted using reference rates as of ${FX_AS_OF}; treat as approximate.`);
  if (unknownCosts.length) {
    notes.push(`Some costs are unknown and are not shown as zero: ${unknownCosts.slice(0, 8).join(", ")}${unknownCosts.length > 8 ? "…" : ""}.`);
  }

  return {
    currency,
    travelers,
    nights,
    days,
    categories: cats,
    total,
    perPerson: travelers ? total / travelers : total,
    verifiedTotal,
    estimatedTotal,
    userTotal,
    paidTotal,
    pendingRoutes,
    notes,
    incomplete: unknownCosts.length > 0 || pendingRoutes > 0,
    unknownCosts,
  };
}
