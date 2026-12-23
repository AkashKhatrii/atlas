import type { Place } from "@/types/domain";
import type { PlanIssue } from "./assessment";

/** Place fields the relationship model reads. */
export type ExperiencePlace = Pick<Place, "slug" | "name"> &
  Partial<Pick<Place, "partOf" | "complex" | "combinedWith" | "sameAs" | "parentSlug" | "kind" | "components" | "timedEntry">>;

export type ExperienceRelation = "same" | "nested" | "complex" | "combined";

/**
 * How two attractions relate:
 * - `same`: one physical attraction (same slug, or recorded as `sameAs`);
 * - `nested`: one is seen inside the other's visit (`partOf`), so it adds no time of its own;
 * - `complex`: distinct parts of one site, visited back to back;
 * - `combined`: distinct attractions usually visited together (often on one ticket).
 * Sharing a city or a location alone is not a relationship.
 */
export function relationBetween(a: ExperiencePlace, b: ExperiencePlace): ExperienceRelation | null {
  if (a.slug === b.slug || a.sameAs === b.slug || b.sameAs === a.slug || (a.sameAs && a.sameAs === b.sameAs)) return "same";
  if (a.partOf === b.slug || b.partOf === a.slug) return "nested";
  if (a.complex && a.complex === b.complex) return "complex";
  if (a.combinedWith?.includes(b.slug) || b.combinedWith?.includes(a.slug)) return "combined";
  return null;
}

export interface CollapsedStops<T> {
  stops: T[];
  /** Parent slug → nested experiences shown as part of its visit. */
  included: Record<string, string[]>;
  /** Nested experiences planned without their parent, replaced by the parent. */
  substituted: { from: string; to: string }[];
  /** Nested experiences dropped because their parent is planned on another day. */
  dropped: string[];
}

/**
 * Folds nested experiences into their parent. A child planned alongside its parent disappears into the
 * parent's visit; a child planned on its own is replaced by the parent (it can only be seen through it),
 * unless the parent is already planned elsewhere in the trip.
 */
export function collapseNested<T>(
  stops: readonly T[],
  slugOf: (stop: T) => string,
  lookup: (slug: string) => ExperiencePlace | undefined,
  make: (slug: string, replacing: T) => T | null,
  plannedElsewhere: ReadonlySet<string> = new Set(),
): CollapsedStops<T> {
  const slugs = new Set(stops.map(slugOf));
  const out: CollapsedStops<T> = { stops: [], included: {}, substituted: [], dropped: [] };
  for (const stop of stops) {
    const place = lookup(slugOf(stop));
    const parent = place?.partOf;
    if (!place || !parent) {
      out.stops.push(stop);
      continue;
    }
    if (slugs.has(parent) || out.stops.some((s) => slugOf(s) === parent)) {
      (out.included[parent] ??= []).push(place.slug);
      continue;
    }
    if (plannedElsewhere.has(parent)) {
      out.dropped.push(place.slug);
      continue;
    }
    const replacement = lookup(parent) ? make(parent, stop) : null;
    if (replacement) {
      out.stops.push(replacement);
      slugs.add(parent);
      (out.included[parent] ??= []).push(place.slug);
      out.substituted.push({ from: place.slug, to: parent });
    } else {
      out.stops.push(stop);
    }
  }
  return out;
}

/** Keeps complex parts and combined attractions back to back, preserving the order of first appearance. */
export function groupRelated<T>(stops: readonly T[], placeOf: (stop: T) => ExperiencePlace | undefined): T[] {
  const remaining = [...stops];
  const out: T[] = [];
  while (remaining.length) {
    const head = remaining.shift()!;
    out.push(head);
    const a = placeOf(head);
    if (!a) continue;
    for (let i = 0; i < remaining.length; ) {
      const b = placeOf(remaining[i]);
      const rel = b ? relationBetween(a, b) : null;
      if (rel === "complex" || rel === "combined") out.push(...remaining.splice(i, 1));
      else i++;
    }
  }
  return out;
}

/**
 * Duplicate and overlapping experiences across a whole itinerary.
 * Explicit repeats (`allowRepeats`) are respected; distinct attractions sharing a site are not flagged.
 */
export function findExperienceIssues(
  days: readonly { dayIndex: number; stops: readonly ExperiencePlace[] }[],
  options: { allowRepeats?: ReadonlySet<string> } = {},
): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const firstDay = new Map<string, number>();
  const allowed = options.allowRepeats ?? new Set<string>();
  const all = days.flatMap((d) => d.stops.map((stop) => ({ stop, dayIndex: d.dayIndex })));

  for (const day of days) {
    const today = new Set<string>();
    for (const stop of day.stops) {
      if (today.has(stop.slug)) {
        issues.push({ severity: "high", code: "duplicate-stop", dayIndex: day.dayIndex, slug: stop.slug, message: `Day ${day.dayIndex + 1}: ${stop.name} is planned twice.` });
        continue;
      }
      today.add(stop.slug);
      const earlier = firstDay.get(stop.slug);
      if (earlier !== undefined && earlier !== day.dayIndex && !allowed.has(stop.slug) && stop.kind !== "destination") {
        issues.push({
          severity: "high",
          code: "repeated-attraction",
          dayIndex: day.dayIndex,
          slug: stop.slug,
          message: `Day ${day.dayIndex + 1}: ${stop.name} was already visited on day ${earlier + 1}.`,
        });
      }
      if (earlier === undefined) firstDay.set(stop.slug, day.dayIndex);
    }
  }

  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      if (a.stop.slug === b.stop.slug) continue;
      const rel = relationBetween(a.stop, b.stop);
      if (rel === "same") {
        issues.push({ severity: "high", code: "same-attraction", dayIndex: b.dayIndex, slug: b.stop.slug, message: `${a.stop.name} and ${b.stop.name} are the same attraction.` });
      } else if (rel === "nested") {
        const [child, parent] = a.stop.partOf === b.stop.slug ? [a, b] : [b, a];
        issues.push({
          severity: "medium",
          code: "nested-double-count",
          dayIndex: child.dayIndex,
          slug: child.stop.slug,
          message: `${child.stop.name} is part of the ${parent.stop.name} visit; scheduling it separately double-counts its time.`,
        });
      } else if (rel === "combined" && a.dayIndex !== b.dayIndex) {
        issues.push({
          severity: "low",
          code: "combined-split",
          dayIndex: b.dayIndex,
          slug: b.stop.slug,
          message: `${a.stop.name} and ${b.stop.name} are usually visited together (often on one ticket) but are on different days.`,
        });
      }
    }
  }
  return issues;
}

/** Whether instructions ask to see a place more than once (e.g. "see the Colosseum again at night"). */
export function requestedRepeats(instructions: string | undefined, places: readonly ExperiencePlace[]): Set<string> {
  const out = new Set<string>();
  if (!instructions || !/\b(again|twice|revisit|return to|second visit|both days)\b/i.test(instructions)) return out;
  const text = instructions.toLowerCase();
  for (const place of places) if (text.includes(place.name.toLowerCase())) out.add(place.slug);
  return out;
}
