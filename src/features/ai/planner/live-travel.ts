import "server-only";
import type { TravelMode } from "@/features/itineraries/types";
import { travelKey } from "@/features/planning/travel";
import type { TravelEstimate } from "@/features/planning/types";
import { getRoute } from "@/features/routing/service";
import type { Place } from "@/types/domain";

const toPoint = (p: Place) => ({ slug: p.slug, name: p.name, coordinates: p.coordinates, countryCode: p.countryCode, transitStop: p.transitStop, place: p });

/**
 * Fills `overrides` with live door-to-door times for the given pairs wherever a live provider answers
 * (Swiss timetable, Google Routes, OSRM). Both directions are filled from one answer, which is close
 * enough for planning; the trip view still fetches each leg itself. Pairs not answered before the
 * deadline keep ATLAS's estimate, so planning never waits on a slow provider.
 */
export async function prefetchLiveTravel(
  pairs: readonly (readonly [Place, Place])[],
  mode: TravelMode,
  overrides: Map<string, TravelEstimate>,
  options: { date?: string | null; deadlineMs: number; concurrency?: number; signal?: AbortSignal },
): Promise<number> {
  const seen = new Set<string>();
  const todo = pairs.filter(([a, b]) => {
    const key = [a.slug, b.slug].sort().join("|");
    if (a.slug === b.slug || seen.has(key) || overrides.has(travelKey(a.slug, b.slug, mode))) return false;
    seen.add(key);
    return true;
  });
  let next = 0;
  let filled = 0;
  let open = true;
  const worker = async () => {
    while (open && next < todo.length && !options.signal?.aborted) {
      const [a, b] = todo[next++];
      try {
        const route = await getRoute({ from: toPoint(a), to: toPoint(b), mode, date: options.date ?? null });
        if (!open || route.verification !== "live") continue;
        for (const [from, to] of [
          [a, b],
          [b, a],
        ]) {
          overrides.set(travelKey(from.slug, to.slug, mode), {
            fromSlug: from.slug,
            toSlug: to.slug,
            mode,
            distanceKm: route.distanceKm,
            durationMin: route.durationMin,
            transfers: route.transfers ?? 0,
            verification: route.basis === "scheduled" ? "timetable" : "provider",
            provider: route.provider.id,
            notes: [],
            journey: route.journey,
          });
        }
        filled++;
      } catch {
        // A failed lookup keeps the estimate.
      }
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(Array.from({ length: Math.min(options.concurrency ?? 4, todo.length) }, worker)),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, options.deadlineMs);
    }),
  ]);
  clearTimeout(timer);
  open = false;
  return filled;
}
