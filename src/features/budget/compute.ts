import type { RouteResult } from "@/features/routing/types";
import type { BudgetCategory, BudgetTier, NightStay, Trip } from "@/features/itineraries/types";
import { deriveLegs, legRequestId } from "@/features/itineraries/operations";
import { FX_AS_OF, FX_SOURCE } from "@/lib/money";
import type { CurrencyCode, Place } from "@/types/domain";
import { buildExpenses, sumKnown, tierOf, type BudgetExpense, type ScenarioTotal } from "./expenses";
import type { HotelNightQuote } from "./quotes";
import { overnightPlace } from "./overnight";

export { overnightPlace };
export type { BudgetExpense, PriceReliability, PriceUnit } from "./expenses";

export type BudgetStyle = "budget" | "mid" | "premium";

export interface BudgetLine {
  label: string;
  amount: number;
  confidence: "verified" | "estimate" | "user";
  detail?: string;
}

export interface CategoryBudget {
  category: BudgetCategory;
  planned: number;
  verified: number;
  estimated: number;
  user: number;
  paid: number;
  lines: BudgetLine[];
}

export interface BudgetSummary {
  currency: CurrencyCode;
  travelers: number;
  nights: number;
  days: number;
  rooms: number;
  tier: BudgetTier;
  categories: Record<BudgetCategory, CategoryBudget>;
  expenses: BudgetExpense[];
  /** Mandatory known + estimated amounts. Optional items and unpriced items are excluded. */
  total: number;
  perPerson: number;
  perDay: number;
  optionalTotal: number;
  contingency: number;
  knownSubtotal: number;
  estimatedSubtotal: number;
  verifiedTotal: number;
  estimatedTotal: number;
  userTotal: number;
  paidTotal: number;
  pendingRoutes: number;
  completeness: number;
  pricedItems: number;
  itemCount: number;
  rateDate: string;
  rateSource: string;
  /** Latest retrieval date among priced items, if any source recorded one. */
  priceDate: string | null;
  scenarios: ScenarioTotal[];
  notes: string[];
  incomplete: boolean;
  unknownCosts: string[];
  fullyVerified: boolean;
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

function confidenceOf(expense: BudgetExpense): BudgetLine["confidence"] {
  if (expense.subcategory === "user") return "user";
  if (expense.reliability === "verified-live") return "verified";
  return "estimate";
}

function project(expenses: BudgetExpense[], currency: CurrencyCode, travelers: number, days: number, nights: number, rooms: number, tier: BudgetTier, notes: string[], contingencyPercent: number | undefined, pendingRoutes: number): BudgetSummary {
  const cats = Object.fromEntries(
    (["transport", "accommodation", "food", "attractions", "activities", "misc"] as BudgetCategory[]).map((c) => [c, emptyCategory(c)]),
  ) as Record<BudgetCategory, CategoryBudget>;

  for (const expense of expenses) {
    if (expense.amount === null || expense.optional) continue;
    const cat = cats[expense.category];
    const confidence = confidenceOf(expense);
    cat.lines.push({
      label: expense.label,
      amount: expense.amount,
      confidence,
      detail:
        expense.subcategory === "hotel"
          ? `${expense.quantity} room${expense.quantity === 1 ? "" : "s"} for ${travelers}`
          : expense.unitPrice === null
            ? undefined
            : `${expense.quantity} × ${expense.unit}${expense.originalCurrency && expense.originalCurrency !== currency ? ` · ${expense.originalAmount} ${expense.originalCurrency}` : ""}`,
    });
    if (confidence === "verified") cat.verified += expense.amount;
    else if (confidence === "user") cat.user += expense.amount;
    else cat.estimated += expense.amount;
  }

  let verifiedTotal = 0;
  let estimatedTotal = 0;
  let userTotal = 0;
  for (const cat of Object.values(cats)) {
    cat.verified = Math.round(cat.verified * 100) / 100;
    cat.estimated = Math.round(cat.estimated * 100) / 100;
    cat.user = Math.round(cat.user * 100) / 100;
    cat.planned = Math.round((cat.verified + cat.estimated + cat.user) * 100) / 100;
    verifiedTotal += cat.verified;
    estimatedTotal += cat.estimated;
    userTotal += cat.user;
  }
  verifiedTotal = Math.round(verifiedTotal * 100) / 100;
  estimatedTotal = Math.round(estimatedTotal * 100) / 100;
  userTotal = Math.round(userTotal * 100) / 100;

  const mandatory = expenses.filter((e) => !e.optional);
  const priced = mandatory.filter((e) => e.amount !== null);
  const unknownCosts = mandatory.filter((e) => e.amount === null).map((e) => e.label);
  const subtotal = Math.round((verifiedTotal + estimatedTotal + userTotal) * 100) / 100;
  const contingency = contingencyPercent ? Math.round(subtotal * contingencyPercent) / 100 : 0;
  const total = Math.round((subtotal + contingency) * 100) / 100;
  const optionalTotal = sumKnown(expenses, (e) => e.optional && e.amount !== null);
  const knownSubtotal = sumKnown(expenses, (e) => !e.optional && e.amount !== null && e.reliability !== "estimated");
  const estimatedOnly = sumKnown(expenses, (e) => !e.optional && e.reliability === "estimated");
  const verifiedOn = expenses.map((e) => e.retrievedAt).filter((d): d is string => Boolean(d)).sort().at(-1) ?? null;

  return {
    currency,
    travelers,
    nights,
    days,
    rooms,
    tier,
    categories: cats,
    expenses,
    total,
    perPerson: travelers ? Math.round((total / travelers) * 100) / 100 : total,
    perDay: days ? Math.round((total / days) * 100) / 100 : total,
    optionalTotal,
    contingency,
    knownSubtotal,
    estimatedSubtotal: estimatedOnly,
    priceDate: verifiedOn,
    verifiedTotal,
    estimatedTotal,
    userTotal,
    paidTotal: 0,
    pendingRoutes,
    completeness: mandatory.length ? Math.round((priced.length / mandatory.length) * 100) : 100,
    pricedItems: priced.length,
    itemCount: mandatory.length,
    rateDate: FX_AS_OF,
    rateSource: FX_SOURCE.name,
    scenarios: [],
    notes,
    incomplete: unknownCosts.length > 0 || pendingRoutes > 0,
    unknownCosts,
    fullyVerified: unknownCosts.length === 0 && estimatedTotal === 0 && pendingRoutes === 0,
  };
}

export function computeBudget(args: {
  trip: Trip;
  places: Map<string, Place>;
  routes: Map<string, RouteResult>;
  currency: CurrencyCode;
  style?: BudgetStyle | BudgetTier;
  stays?: (NightStay | null)[];
  hotelQuotes?: HotelNightQuote[];
}): BudgetSummary {
  const tier = args.trip.budget?.tier ?? tierOf(args.style);
  const built = buildExpenses({ ...args, tier });
  const pendingRoutes = deriveLegs(args.trip, args.stays).filter((leg) => !args.routes.has(legRequestId(leg))).length;
  const summary = project(
    built.expenses,
    args.currency,
    args.trip.travelers,
    args.trip.days.length,
    Math.max(0, args.trip.days.length - 1),
    built.rooms,
    tier,
    built.notes,
    args.trip.budget?.contingencyPercent,
    pendingRoutes,
  );
  summary.paidTotal = args.trip.expenses.filter((e) => e.paid).reduce((sum, e) => sum + (built.expenses.find((x) => x.id === `user-${e.id}`)?.amount ?? 0), 0);
  summary.scenarios = (["budget", "comfortable", "premium"] as BudgetTier[]).map((scenario) => {
    const next = buildExpenses({
      ...args,
      hotelQuotes: [],
      tier: scenario,
      trip: { ...args.trip, budget: { ...args.trip.budget, tier: scenario, hotelTier: scenario, foodTier: scenario, transportTier: scenario } },
    });
    const unknown = next.expenses.some((e) => !e.optional && e.amount === null && (e.category === "accommodation" || e.category === "food"));
    const total = sumKnown(next.expenses, (e) => !e.optional && e.amount !== null);
    return {
      tier: scenario,
      total: unknown ? null : total,
      complete: !unknown,
      note: unknown ? "This tier has no published hotel or food price for part of the trip." : undefined,
    };
  });
  return summary;
}
