import { CITY_COSTS, COUNTRY_COSTS, type CostTier, type CountryCostBaseline } from "@/data/catalog/country-costs";
import { costUnit } from "@/features/routing/cost";
import type { RouteResult } from "@/features/routing/types";
import { resolveStays } from "@/features/itineraries/stays";
import type { BudgetCategory, BudgetTier, NightStay, Trip } from "@/features/itineraries/types";
import { deriveLegs, legRequestId, roomsFor } from "@/features/itineraries/operations";
import { haversineKm } from "@/lib/geo";
import { convert, exchangeRate, FX_AS_OF, FX_SOURCE, midpoint } from "@/lib/money";
import type { CurrencyCode, Place, PriceInfo } from "@/types/domain";
import { overnightPlace } from "./overnight";
import type { HotelNightQuote } from "./quotes";

export type PriceUnit = "person" | "room" | "night" | "vehicle" | "booking" | "km" | "day" | "fixed" | "free" | "unknown";
export type PriceReliability = "verified-live" | "reference" | "estimated" | "unknown";
export type TaxStatus = "included" | "excluded" | "unknown";

export interface BudgetExpense {
  id: string;
  category: BudgetCategory;
  subcategory: string;
  label: string;
  unit: PriceUnit;
  /** Price of one unit, in `originalCurrency`. Null when the price is unknown. */
  unitPrice: number | null;
  quantity: number;
  originalAmount: number | null;
  originalCurrency: CurrencyCode | null;
  /** Amount in the display currency. Null when unknown — never treated as zero. */
  amount: number | null;
  currency: CurrencyCode;
  exchangeRate: number | null;
  rateDate: string | null;
  sourceUrl?: string;
  retrievedAt?: string;
  reliability: PriceReliability;
  tax: TaxStatus;
  optional: boolean;
  dayIndex?: number;
}

export interface ScenarioTotal {
  tier: BudgetTier;
  total: number | null;
  complete: boolean;
  note?: string;
}

const LOCAL_HOP_KM = 30;

export function tierOf(style: "budget" | "mid" | "premium" | BudgetTier | undefined): BudgetTier {
  if (style === "budget" || style === "premium" || style === "comfortable") return style;
  return "comfortable";
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function reliabilityOf(price: PriceInfo | undefined, fallback: PriceReliability): PriceReliability {
  if (!price) return fallback;
  if (price.confidence === "verified") return "verified-live";
  if (price.asOf) return "reference";
  return "estimated";
}

function ratesFor(base: Place | undefined, tier: BudgetTier): { tier: CostTier; baseline: CountryCostBaseline; city: boolean } | null {
  if (!base) return null;
  const baseline = CITY_COSTS[base.slug] ?? (base.parentSlug ? CITY_COSTS[base.parentSlug] : undefined) ?? COUNTRY_COSTS[base.countryCode];
  if (!baseline) return null;
  const city = Boolean(CITY_COSTS[base.slug] ?? (base.parentSlug ? CITY_COSTS[base.parentSlug] : undefined));
  if (tier === "comfortable") return { tier: baseline, baseline, city };
  const published = baseline.tiers?.[tier];
  if (!published) return null;
  return { tier: published, baseline, city };
}

/** Swiss catalogue costs are ranges. Budget uses the low end, comfortable the midpoint, premium the high end. */
function swissAmount(price: PriceInfo, tier: BudgetTier): number {
  if (!price.amountMax || price.amountMax === price.amount) return price.amount;
  if (tier === "budget") return price.amount;
  if (tier === "premium") return price.amountMax;
  return midpoint(price);
}

function line(partial: Omit<BudgetExpense, "amount" | "exchangeRate" | "rateDate" | "currency"> & { currency: CurrencyCode }): BudgetExpense {
  const { currency, originalAmount, originalCurrency } = partial;
  if (originalAmount === null || !originalCurrency) {
    return { ...partial, amount: null, exchangeRate: null, rateDate: null };
  }
  const rate = exchangeRate(originalCurrency, currency);
  return {
    ...partial,
    amount: round2(convert(originalAmount, originalCurrency, currency)),
    exchangeRate: originalCurrency === currency ? 1 : round2(rate * 10000) / 10000,
    rateDate: originalCurrency === currency ? null : FX_AS_OF,
  };
}

export function buildExpenses(args: {
  trip: Trip;
  places: Map<string, Place>;
  routes: Map<string, RouteResult>;
  currency: CurrencyCode;
  tier: BudgetTier;
  stays?: (NightStay | null)[];
  hotelQuotes?: HotelNightQuote[];
}): { expenses: BudgetExpense[]; rooms: number; notes: string[] } {
  const { trip, places, routes, currency } = args;
  const quotes = new Map((args.hotelQuotes ?? []).map((quote) => [quote.dayIndex, quote]));
  const prefs = trip.budget ?? {};
  const hotelTier = prefs.hotelTier ?? args.tier;
  const foodTier = prefs.foodTier ?? args.tier;
  const transportTier = prefs.transportTier ?? args.tier;
  const stays = args.stays ?? resolveStays(trip, (s) => places.get(s));
  const rooms = roomsFor(trip);
  const optional = new Set(prefs.optionalStopIds ?? []);
  const notes: string[] = [];
  const expenses: BudgetExpense[] = [];
  const days = trip.days.length;
  const nights = Math.max(0, days - 1);
  const travelers = trip.travelers;

  const pushUnknown = (partial: Omit<BudgetExpense, "amount" | "exchangeRate" | "rateDate" | "currency" | "unitPrice" | "originalAmount" | "originalCurrency" | "reliability" | "unit">) => {
    expenses.push(
      line({
        ...partial,
        unit: "unknown",
        unitPrice: null,
        originalAmount: null,
        originalCurrency: null,
        reliability: "unknown",
        currency,
      }),
    );
  };

  if (prefs.breakfastIncluded && trip.days.some((d) => d.stops.length)) {
    expenses.push(
      line({
        id: "breakfast-included",
        category: "food",
        subcategory: "breakfast",
        label: "Hotel breakfast included",
        unit: "free",
        unitPrice: 0,
        quantity: 1,
        originalAmount: 0,
        originalCurrency: currency,
        reliability: "reference",
        tax: "included",
        optional: false,
        currency,
      }),
    );
  }

  if (trip.days.some((d) => d.stops.length)) {
    for (let i = 0; i < days; i++) {
      const base = overnightPlace(trip, i, places, stays);
      const placeCosts = base?.costs ?? (base?.parentSlug ? places.get(base.parentSlug)?.costs : undefined);
      const hotelRates = ratesFor(base, hotelTier);
      const foodRates = ratesFor(base, foodTier);
      const transportRates = ratesFor(base, transportTier);
      const activityRates = ratesFor(base, args.tier);

      if (i < nights) {
        const entered = prefs.hotelNightly?.[String(i)];
        const quote = quotes.get(i);
        if (entered) {
          expenses.push(
            line({
              id: `lodging-${i}`,
              category: "accommodation",
              subcategory: "hotel",
              label: `Night ${i + 1} · ${entered.hotelName ?? base?.name ?? "Stay"}`,
              unit: "room",
              unitPrice: entered.amount,
              quantity: rooms,
              originalAmount: entered.amount * rooms,
              originalCurrency: entered.currency,
              reliability: "reference",
              tax: "unknown",
              optional: false,
              dayIndex: i,
              currency,
            }),
          );
        } else if (quote) {
          expenses.push(
            line({
              id: `lodging-${i}`,
              category: "accommodation",
              subcategory: "hotel",
              label: `Night ${i + 1} · ${quote.hotelName ?? base?.name ?? "Stay"}`,
              unit: "room",
              unitPrice: quote.nightly,
              quantity: rooms,
              originalAmount: quote.nightly * rooms,
              originalCurrency: quote.currency,
              reliability: "verified-live",
              tax: quote.tax,
              optional: false,
              dayIndex: i,
              sourceUrl: quote.sourceUrl,
              retrievedAt: quote.retrievedAt.slice(0, 10),
              currency,
            }),
          );
        } else if (placeCosts) {
          const unitPrice = swissAmount(placeCosts.lodgingPerNight, hotelTier);
          expenses.push(
            line({
              id: `lodging-${i}`,
              category: "accommodation",
              subcategory: "hotel",
              label: `Night ${i + 1} · ${base?.name ?? "Stay"}`,
              unit: "room",
              unitPrice,
              quantity: rooms,
              originalAmount: unitPrice * rooms,
              originalCurrency: placeCosts.lodgingPerNight.currency,
              reliability: reliabilityOf(placeCosts.lodgingPerNight, "estimated"),
              tax: "unknown",
              optional: false,
              dayIndex: i,
              sourceUrl: placeCosts.lodgingPerNight.sourceUrl,
              retrievedAt: placeCosts.lodgingPerNight.asOf,
              currency,
            }),
          );
        } else if (hotelRates) {
          expenses.push(
            line({
              id: `lodging-${i}`,
              category: "accommodation",
              subcategory: "hotel",
              label: `Night ${i + 1} · ${base?.name ?? "Stay"}`,
              unit: "room",
              unitPrice: hotelRates.tier.lodging,
              quantity: rooms,
              originalAmount: hotelRates.tier.lodging * rooms,
              originalCurrency: hotelRates.baseline.currency,
              reliability: "reference",
              tax: "unknown",
              optional: false,
              dayIndex: i,
              sourceUrl: hotelRates.baseline.sourceUrl,
              retrievedAt: hotelRates.baseline.asOf,
              currency,
            }),
          );
        } else {
          pushUnknown({
            id: `lodging-${i}`,
            category: "accommodation",
            subcategory: "hotel",
            label: `Night ${i + 1} accommodation`,
            quantity: rooms,
            tax: "unknown",
            optional: false,
            dayIndex: i,
          });
        }
      }

      const foodPrice = placeCosts ? swissAmount(placeCosts.foodPerDay, foodTier) : foodRates?.tier.food;
      const foodCurrency = placeCosts?.foodPerDay.currency ?? foodRates?.baseline.currency;
      if (foodPrice !== undefined && foodCurrency) {
        // A published daily food figure is one per-person day. Breakfast, lunch and dinner are not split:
        // the sources used here do not publish meal-level prices, and hotel breakfast is not recorded.
        expenses.push(
          line({
            id: `food-${i}`,
            category: "food",
            subcategory: "meals",
            label: `Day ${i + 1} meals · ${base?.name ?? "Stay"}`,
            unit: "person",
            unitPrice: foodPrice,
            quantity: travelers,
            originalAmount: foodPrice * travelers,
            originalCurrency: foodCurrency,
            reliability: placeCosts ? reliabilityOf(placeCosts.foodPerDay, "estimated") : "reference",
            tax: "unknown",
            optional: false,
            dayIndex: i,
            sourceUrl: placeCosts?.foodPerDay.sourceUrl ?? foodRates?.baseline.sourceUrl,
            retrievedAt: placeCosts?.foodPerDay.asOf ?? foodRates?.baseline.asOf,
            currency,
          }),
        );
      } else {
        pushUnknown({
          id: `food-${i}`,
          category: "food",
          subcategory: "meals",
          label: `Day ${i + 1} food`,
          quantity: travelers,
          tax: "unknown",
          optional: false,
          dayIndex: i,
        });
      }

      const local = placeCosts ? undefined : transportRates?.tier.localTransport;
      if (local !== undefined && transportRates) {
        expenses.push(
          line({
            id: `local-${i}`,
            category: "transport",
            subcategory: "local",
            label: `Day ${i + 1} · local transport`,
            unit: "person",
            unitPrice: local,
            quantity: travelers,
            originalAmount: local * travelers,
            originalCurrency: transportRates.baseline.currency,
            reliability: "reference",
            tax: "unknown",
            optional: false,
            dayIndex: i,
            sourceUrl: transportRates.baseline.sourceUrl,
            retrievedAt: transportRates.baseline.asOf,
            currency,
          }),
        );
      } else if (!placeCosts) {
        pushUnknown({
          id: `local-${i}`,
          category: "transport",
          subcategory: "local",
          label: `Day ${i + 1} local transport`,
          quantity: travelers,
          tax: "unknown",
          optional: false,
          dayIndex: i,
        });
      }

      const dayStops = trip.days[i]?.stops ?? [];
      const pricedAdmission = dayStops.some((s) => places.get(s.placeSlug)?.admission.some((a) => a.amount > 0));
      const sightseeing = activityRates?.tier.sightseeing;
      if (!pricedAdmission && sightseeing !== undefined && activityRates) {
        expenses.push(
          line({
            id: `sightseeing-${i}`,
            category: "activities",
            subcategory: "sightseeing-allowance",
            label: `Day ${i + 1} · sightseeing allowance`,
            unit: "person",
            unitPrice: sightseeing,
            quantity: travelers,
            originalAmount: sightseeing * travelers,
            originalCurrency: activityRates.baseline.currency,
            reliability: "reference",
            tax: "unknown",
            optional: false,
            dayIndex: i,
            sourceUrl: activityRates.baseline.sourceUrl,
            retrievedAt: activityRates.baseline.asOf,
            currency,
          }),
        );
      } else if (!pricedAdmission && dayStops.length > 0 && !activityRates) {
        pushUnknown({
          id: `sightseeing-${i}`,
          category: "activities",
          subcategory: "sightseeing-allowance",
          label: `Day ${i + 1} sightseeing`,
          quantity: travelers,
          tax: "unknown",
          optional: false,
          dayIndex: i,
        });
      }
    }
  }

  const seen = new Set<string>();
  for (const day of trip.days) {
    for (const stop of day.stops) {
      if (seen.has(stop.placeSlug)) continue;
      seen.add(stop.placeSlug);
      const place = places.get(stop.placeSlug);
      if (!place) continue;
      const isOptional = optional.has(stop.id);
      const paid = place.admission.find((a) => a.amount > 0);
      const free = place.costCategory === "free" || place.admission.some((a) => a.amount === 0 && !a.amountMax);
      if (paid) {
        const unit: PriceUnit = place.admissionUnit === "vehicle" || place.admissionUnit === "booking" ? place.admissionUnit : "person";
        const quantity = unit === "person" ? travelers : 1;
        expenses.push(
          line({
            id: `admission-${place.slug}`,
            category: "attractions",
            subcategory: "admission",
            label: `${place.name} · ${paid.label}`,
            unit,
            unitPrice: midpoint(paid),
            quantity,
            originalAmount: midpoint(paid) * quantity,
            originalCurrency: paid.currency,
            reliability: reliabilityOf(paid, "estimated"),
            tax: "unknown",
            optional: isOptional,
            sourceUrl: paid.sourceUrl,
            retrievedAt: paid.asOf,
            currency,
          }),
        );
      } else if (free) {
        expenses.push(
          line({
            id: `admission-${place.slug}`,
            category: "attractions",
            subcategory: "admission",
            label: `${place.name} · free`,
            unit: "free",
            unitPrice: 0,
            quantity: 1,
            originalAmount: 0,
            originalCurrency: currency,
            reliability: "reference",
            tax: "included",
            optional: isOptional,
            currency,
          }),
        );
      } else if (place.kind === "attraction" || place.costCategory === "unknown" || place.costCategory === "paid") {
        pushUnknown({
          id: `admission-${place.slug}`,
          category: "attractions",
          subcategory: "admission",
          label: `${place.name} admission`,
          quantity: travelers,
          tax: "unknown",
          optional: isOptional,
        });
      }
    }
  }

  for (const leg of deriveLegs(trip, stays)) {
    const route = routes.get(legRequestId(leg));
    const from = places.get(leg.fromSlug)?.name ?? leg.fromSlug;
    const to = places.get(leg.toSlug)?.name ?? leg.toSlug;
    const label = `${from} → ${to}`;
    if (!route) {
      pushUnknown({
        id: `leg-${leg.key}`,
        category: "transport",
        subcategory: "intercity",
        label: `${label} transport`,
        quantity: 1,
        tax: "unknown",
        optional: false,
        dayIndex: leg.dayIndex,
      });
      continue;
    }
    const price = route.fare ?? route.costEstimate;
    if (!price) {
      const a = places.get(leg.fromSlug);
      const b = places.get(leg.toSlug);
      const localHop = a && b && a.countryCode === b.countryCode && haversineKm(a.coordinates, b.coordinates) < LOCAL_HOP_KM;
      const covered = localHop && Boolean(a && (CITY_COSTS[a.slug] ?? COUNTRY_COSTS[a.countryCode])?.localTransport !== undefined);
      if (covered) continue;
      pushUnknown({
        id: `leg-${leg.key}`,
        category: "transport",
        subcategory: "intercity",
        label: `${label} transport`,
        quantity: 1,
        tax: "unknown",
        optional: false,
        dayIndex: leg.dayIndex,
      });
      continue;
    }
    const perPerson = costUnit(leg.mode) === "person";
    const estimated = !route.fare && Boolean(route.costEstimate);
    const unit: PriceUnit = estimated ? "km" : perPerson ? "person" : "vehicle";
    const quantity = estimated ? route.distanceKm * (perPerson ? travelers : 1) : perPerson ? travelers : 1;
    const unitPrice = estimated && quantity > 0 ? price.amount / route.distanceKm : price.amount;
    expenses.push(
      line({
        id: `leg-${leg.key}`,
        category: "transport",
        subcategory: route.fare ? "fare" : "intercity",
        label,
        unit,
        unitPrice,
        quantity,
        originalAmount: price.amount * (perPerson ? travelers : 1),
        originalCurrency: price.currency,
        reliability: price.confidence === "verified" ? "verified-live" : estimated ? "estimated" : price.asOf ? "reference" : "estimated",
        tax: "unknown",
        optional: false,
        dayIndex: leg.dayIndex,
        sourceUrl: price.sourceUrl,
        retrievedAt: price.asOf,
        currency,
      }),
    );
  }

  for (const e of trip.expenses) {
    expenses.push(
      line({
        id: `user-${e.id}`,
        category: e.category,
        subcategory: "user",
        label: e.label,
        unit: "fixed",
        unitPrice: e.amount,
        quantity: 1,
        originalAmount: e.amount,
        originalCurrency: e.currency,
        reliability: "reference",
        tax: "unknown",
        optional: false,
        currency,
      }),
    );
  }

  for (const item of [
    { id: "visa", label: "Visa" },
    { id: "insurance", label: "Travel insurance" },
    { id: "sim", label: "SIM or mobile data" },
  ]) {
    pushUnknown({
      id: item.id,
      category: "misc",
      subcategory: item.id,
      label: item.label,
      quantity: travelers,
      tax: "unknown",
      optional: true,
    });
  }

  if (trip.defaultMode === "driving") {
    pushUnknown({
      id: "car-rental",
      category: "transport",
      subcategory: "rental",
      label: "Car rental",
      quantity: 1,
      tax: "unknown",
      optional: false,
    });
  }

  notes.push(`Converted amounts use ${FX_SOURCE.name} as of ${FX_SOURCE.asOf}. Original prices stay in their source currency.`);
  if (nights > 0 && trip.days.some((day) => day.stops.length)) {
    const live = expenses.some((expense) => expense.subcategory === "hotel" && expense.reliability === "verified-live");
    const entered = Boolean(prefs.hotelNightly && Object.keys(prefs.hotelNightly).length);
    if (!trip.startDate) notes.push("Set trip dates to look up hotel prices for the stay. Current hotel rates are not date-specific.");
    else if (!live && !entered) notes.push("Hotel rates are city averages, not prices for these dates.");
    else if (live) notes.push("Live hotel prices apply to the selected hotel tier. Scenario totals still use reference rates.");
  }
  notes.push("Hotel taxes and fees are not included: the published averages do not say whether tax is included.");
  notes.push("Breakfast, lunch and dinner are not split, and hotel breakfast is not deducted, because those prices are not recorded.");
  notes.push("Visa, insurance and mobile data are listed as unpriced. No contingency is added unless you set one.");
  const unguided = expenses.filter((e) => e.amount === null && (e.subcategory === "hotel" || e.subcategory === "meals") && e.dayIndex !== undefined);
  if (unguided.length) {
    const days = [...new Set(unguided.map((e) => (e.dayIndex ?? 0) + 1))].sort((a, b) => a - b);
    notes.push(`No accommodation or food guidance for days ${days.join(", ")}. Those nights and meals stay unpriced.`);
  }
  if (expenses.some((e) => !e.optional && e.amount === null)) {
    notes.push("Some mandatory costs are unknown. Unknown prices are listed and are not treated as zero.");
  }
  if (nights > 0 && travelers > rooms * 2) {
    notes.push(`${travelers} people in ${rooms} room${rooms === 1 ? "" : "s"} may need a larger room than the double-room average.`);
  }
  if (prefs.breakfastIncluded) {
    notes.push("Hotel breakfast is marked included. The daily food figure is not reduced, because a breakfast price is not published.");
  }

  return { expenses, rooms, notes };
}

export function sumKnown(expenses: BudgetExpense[], pred: (e: BudgetExpense) => boolean): number {
  return round2(expenses.filter(pred).reduce((sum, e) => sum + (e.amount ?? 0), 0));
}
