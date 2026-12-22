import { haversineKm } from "@/lib/geo";
import type { LngLat } from "@/types/domain";

export interface OrderPoint {
  slug: string;
  coordinates: LngLat;
  /** Destination an attraction belongs to; kept before its attractions on the same day. */
  parentSlug?: string;
}

/** Within each day, move a destination ahead of its own attractions (arrive, then explore). */
function parentsFirst(day: OrderPoint[]): OrderPoint[] {
  const out = [...day];
  for (const parent of day) {
    const firstChild = out.findIndex((p) => p.parentSlug === parent.slug);
    const parentIndex = out.indexOf(parent);
    if (firstChild !== -1 && firstChild < parentIndex) {
      out.splice(parentIndex, 1);
      out.splice(firstChild, 0, parent);
    }
  }
  return out;
}

const pathKm = (pts: OrderPoint[]) => pts.slice(1).reduce((sum, p, i) => sum + haversineKm(pts[i].coordinates, p.coordinates), 0);

/**
 * Shortest open path through all points starting at `points[0]`
 * (nearest-neighbour construction, then 2-opt improvement). Straight-line
 * distances only — a heuristic for ordering, not a route.
 */
export function optimisePath(points: OrderPoint[]): OrderPoint[] {
  if (points.length <= 3) return [...points];
  const [start, ...rest] = points;
  const path = [start];
  const remaining = [...rest];
  while (remaining.length) {
    const last = path.at(-1)!;
    let best = 0;
    for (let i = 1; i < remaining.length; i++) {
      if (haversineKm(last.coordinates, remaining[i].coordinates) < haversineKm(last.coordinates, remaining[best].coordinates)) best = i;
    }
    path.push(remaining.splice(best, 1)[0]);
  }

  // 2-opt on an open path; index 0 stays fixed.
  let improved = true;
  for (let guard = 0; improved && guard < 50; guard++) {
    improved = false;
    for (let i = 1; i < path.length - 1; i++) {
      for (let k = i + 1; k < path.length; k++) {
        const candidate = [...path.slice(0, i), ...path.slice(i, k + 1).reverse(), ...path.slice(k + 1)];
        if (pathKm(candidate) + 1e-9 < pathKm(path)) {
          path.splice(0, path.length, ...candidate);
          improved = true;
        }
      }
    }
  }
  return path;
}

export interface OrderSuggestion {
  slugsByDay: string[][];
  beforeKm: number;
  afterKm: number;
  changed: boolean;
}

/**
 * Re-orders a trip's stops to reduce back-tracking while keeping the first
 * stop and the number of stops per day unchanged.
 */
export function suggestOrder(days: OrderPoint[][]): OrderSuggestion {
  const flat = days.flat();
  const optimised = optimisePath(flat);
  const proposedDays: OrderPoint[][] = [];
  let cursor = 0;
  for (const day of days) {
    proposedDays.push(parentsFirst(optimised.slice(cursor, cursor + day.length)));
    cursor += day.length;
  }
  const proposed = proposedDays.flat();
  const beforeKm = pathKm(flat);
  const afterKm = pathKm(proposed);
  const changed = flat.some((p, i) => p.slug !== proposed[i].slug) && afterKm < beforeKm * 0.97;
  const slugsByDay = proposedDays.map((d) => d.map((p) => p.slug));
  return { slugsByDay, beforeKm, afterKm, changed };
}

export interface TravelWarning {
  dayIndex: number;
  minutes: number;
  message: string;
}

/** Flags days whose travel time is likely to crowd out sightseeing. */
export function travelWarnings(minutesByDay: number[], limitMinutes = 300): TravelWarning[] {
  return minutesByDay.flatMap((minutes, dayIndex) =>
    minutes > limitMinutes
      ? [
          {
            dayIndex,
            minutes,
            message: `Day ${dayIndex + 1} has about ${Math.round(minutes / 6) / 10} h of travel — consider splitting it or adding a night in between.`,
          },
        ]
      : [],
  );
}
