import type { Place } from "@/types/domain";
import type { PlanIssue } from "./assessment";
import { isMajorExcursion } from "./metadata";
import { maxSharedTravelMin } from "./travel";
import type { InterpretedRequest, TravelLookup } from "./types";

/** Door-to-door intercity minutes per trip day that still leave a trip mostly about the places, not the trains. */
const INTERCITY_MIN_PER_DAY = { relaxed: 40, balanced: 50, packed: 65 } as const;
/** Exhaustive reordering stays cheap up to this many bases (7! orders). */
const MAX_REORDER_BASES = 7;

export interface RouteHop {
  from: Place;
  to: Place;
  minutes: number;
  kind: "arrival" | "transfer" | "departure";
}

export interface RouteAssessment {
  hops: RouteHop[];
  totalMin: number;
  budgetMin: number;
  /** A cheaper order of the same bases, when one saves a meaningful amount of travel. */
  betterOrder: { bases: Place[]; totalMin: number } | null;
  issues: PlanIssue[];
}

export function intercityBudgetMin(request: Pick<InterpretedRequest, "days" | "pace">): number {
  return request.days * INTERCITY_MIN_PER_DAY[request.pace];
}

/** Consecutive overnight bases, collapsed: [a, a, b, b, c] → [a, b, c]. */
export function baseSequence(bases: readonly Place[]): Place[] {
  return bases.filter((b, i) => i === 0 || bases[i - 1].slug !== b.slug);
}

function hopsFor(bases: readonly Place[], request: InterpretedRequest, travel: TravelLookup): RouteHop[] {
  const hops: RouteHop[] = [];
  const add = (from: Place | null, to: Place | null, kind: RouteHop["kind"]) => {
    if (from && to && from.slug !== to.slug) hops.push({ from, to, kind, minutes: travel(from, to, request.mode).durationMin });
  };
  add(request.arrival, bases[0] ?? null, "arrival");
  for (let i = 1; i < bases.length; i++) add(bases[i - 1], bases[i], "transfer");
  add(bases.at(-1) ?? null, request.departure, "departure");
  return hops;
}

const total = (hops: readonly RouteHop[]) => hops.reduce((sum, h) => sum + h.minutes, 0);

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [items.slice()];
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}

const hours = (min: number) => `${Math.round(min / 30) / 2} h`;

/**
 * Intercity travel of a route — arrival to the first base, base changes, last base to departure — against
 * a budget for the trip's length and pace, and whether another order of the same bases travels less.
 * Destination-agnostic: it only reads the travel lookup (live timetable where available, else estimates).
 */
export function assessRoute(bases: readonly Place[], request: InterpretedRequest, travel: TravelLookup, catalog?: readonly Place[]): RouteAssessment {
  const sequence = baseSequence(bases);
  const hops = hopsFor(sequence, request, travel);
  const totalMin = total(hops);
  const budgetMin = intercityBudgetMin(request);
  const issues: PlanIssue[] = [];

  if (sequence.length >= 2 && totalMin > budgetMin) {
    const longest = [...hops].sort((a, b) => b.minutes - a.minutes)[0];
    issues.push({
      severity: "medium",
      code: "transport-burden",
      message:
        `About ${hours(totalMin)} of intercity travel (arrival, ${sequence.length - 1} base change${sequence.length > 2 ? "s" : ""}, departure) ` +
        `over ${request.days} days; about ${hours(budgetMin)} suits a ${request.pace} pace. ` +
        `The longest leg is ${longest.from.name} → ${longest.to.name} (about ${hours(longest.minutes)}). Fewer bases or day trips would cut this.`,
    });
  }

  let betterOrder: RouteAssessment["betterOrder"] = null;
  const unique = new Set(sequence.map((b) => b.slug)).size === sequence.length;
  if (unique && sequence.length >= 2 && sequence.length <= MAX_REORDER_BASES) {
    for (const order of permutations(sequence)) {
      const cost = total(hopsFor(order, request, travel));
      if (!betterOrder || cost < betterOrder.totalMin) betterOrder = { bases: order, totalMin: cost };
    }
    if (betterOrder && totalMin - betterOrder.totalMin < Math.max(45, totalMin * 0.15)) betterOrder = null;
  }
  if (betterOrder) {
    issues.push({
      severity: "medium",
      code: "route-order",
      message: `Visiting ${betterOrder.bases.map((b) => b.name).join(" → ")} instead would save about ${hours(totalMin - betterOrder.totalMin)} of travel.`,
    });
  }
  if (catalog) issues.push(...strandedExcursions(bases, request, travel, catalog));
  return { hops, totalMin, budgetMin, betterOrder, issues };
}

/**
 * A one-night base reached and left by long journeys has no free day, so a full-day excursion that is
 * its headline draw can't be done. Overnight experiences (a cruise with cabins) are the exception:
 * they start the afternoon of arrival and the night is part of them.
 */
export function strandedExcursions(bases: readonly Place[], request: InterpretedRequest, travel: TravelLookup, catalog: readonly Place[]): PlanIssue[] {
  const runs: { base: Place; nights: number }[] = [];
  for (const b of bases) {
    if (runs.at(-1)?.base.slug === b.slug) runs.at(-1)!.nights++;
    else runs.push({ base: b, nights: 1 });
  }
  const shared = maxSharedTravelMin(request.pace);
  const leg = (from: Place | null | undefined, to: Place | null | undefined) =>
    from && to && from.slug !== to.slug ? travel(from, to, request.mode).durationMin : 0;
  const issues: PlanIssue[] = [];
  runs.forEach(({ base, nights }, i) => {
    if (nights !== 1) return;
    const inbound = leg(i === 0 ? request.arrival : runs[i - 1].base, base);
    const outbound = leg(base, i === runs.length - 1 ? request.departure : runs[i + 1].base);
    if (inbound <= shared || outbound <= shared) return;
    const headline = catalog.find(
      (p) => p.parentSlug === base.slug && p.editorialPriority === 1 && isMajorExcursion(p) && !p.overnightExperience,
    );
    if (!headline) return;
    issues.push({
      severity: "medium",
      code: "stranded-excursion",
      slug: headline.slug,
      message: `${base.name} has one night between two long journeys (about ${hours(inbound)} in, ${hours(outbound)} out), which leaves no day for ${headline.name}, its main draw. Give ${base.name} a second night, or leave it out.`,
    });
  });
  return issues;
}

/** Door-to-door minutes between candidate bases (and the arrival and departure points) for route design. */
export function journeyMatrix(places: readonly Place[], request: InterpretedRequest, travel: TravelLookup) {
  const out: { from: string; to: string; minutes: number; basis: "live" | "estimate" }[] = [];
  for (let i = 0; i < places.length; i++) {
    for (let j = i + 1; j < places.length; j++) {
      const estimate = travel(places[i], places[j], request.mode);
      out.push({ from: places[i].slug, to: places[j].slug, minutes: estimate.durationMin, basis: estimate.verification === "estimate" ? "estimate" : "live" });
    }
  }
  return out;
}
