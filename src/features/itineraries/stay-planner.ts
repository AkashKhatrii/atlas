import "server-only";
import { listPlaces } from "@/features/destinations/catalog";
import type { RouteResult } from "@/features/routing/types";
import { haversineKm } from "@/lib/geo";
import type { LngLat, Place } from "@/types/domain";
import { dayDate, legKey, legRequestId } from "./operations";
import { loadTripPlaces, routeLegs } from "./server";
import { CHECKOUT_MINUTES, resolveStays, stayChanges } from "./stays";
import type { NightStay, Trip, TripLeg } from "./types";

/** Towns further than this from both ends of a night aren't considered. */
const MAX_CANDIDATE_KM = 45;
/** Candidates per night that get real routes (besides the current stay). */
const SHORTLIST = 3;

export interface StayNight {
  dayIndex: number;
  slug: string;
  name: string;
  /** Evening leg into the stay plus next morning's leg out, in minutes. */
  travelMin: number;
  current: { slug: string; name: string; travelMin: number } | null;
  /** The traveller picked this night's stay; it's kept as is. */
  locked: boolean;
}

export interface StayPlan {
  nights: StayNight[];
  suggested: { travelMin: number; changes: number };
  current: { travelMin: number; changes: number };
  checkoutMinutes: number;
  /** Some compared times are demo estimates because live routing wasn't available. */
  usesEstimates: boolean;
  notes: string[];
}

interface Night {
  dayIndex: number;
  evening: Place | undefined;
  morning: Place | undefined;
  candidates: Place[];
}

const towns = () => listPlaces().filter((p) => p.kind === "destination");

/** Straight-line cost of staying at `c` for a night: used only to shortlist candidates. */
function roughKm(c: LngLat, night: Night) {
  return (night.evening ? haversineKm(night.evening.coordinates, c) : 0) + (night.morning ? haversineKm(c, night.morning.coordinates) : 0);
}

export async function suggestStays(trip: Trip): Promise<StayPlan> {
  const places = await loadTripPlaces(trip);
  const lookup = (s: string) => places.get(s);
  const currentStays = resolveStays(trip, lookup);
  const notes: string[] = [];

  const nights: Night[] = trip.days.slice(0, -1).map((day, i) => {
    const evening = places.get(day.stops.at(-1)?.placeSlug ?? "");
    const morning = places.get(trip.days[i + 1].stops[0]?.placeSlug ?? "");
    const current = currentStays[i] ? places.get(currentStays[i]!.slug) : undefined;
    if (day.stay && current) return { dayIndex: i, evening, morning, candidates: [current] };
    const night: Night = { dayIndex: i, evening, morning, candidates: [] };
    const anchors = [evening, morning].filter((p): p is Place => p !== undefined);
    if (!anchors.length) return { ...night, candidates: current ? [current] : [] };
    const nearby = towns()
      .filter((t) => anchors.some((a) => haversineKm(a.coordinates, t.coordinates) <= MAX_CANDIDATE_KM))
      .sort((a, b) => roughKm(a.coordinates, night) - roughKm(b.coordinates, night))
      .slice(0, SHORTLIST);
    const candidates = current && !nearby.some((t) => t.slug === current.slug) ? [current, ...nearby] : nearby;
    return { ...night, candidates };
  });

  // Real routes for every candidate: the evening leg in and the next morning's leg out.
  const leg = (from: Place, to: Place, dayIndex: number): TripLeg => {
    const key = legKey(from.slug, to.slug);
    return {
      key,
      kind: "stop",
      fromSlug: from.slug,
      toSlug: to.slug,
      dayIndex,
      mode: trip.legModes[key] ?? trip.defaultMode,
      date: dayDate(trip, dayIndex),
    };
  };
  const legsFor = (n: Night, c: Place) => [
    ...(n.evening && n.evening.slug !== c.slug ? [leg(n.evening, c, n.dayIndex)] : []),
    ...(n.morning && n.morning.slug !== c.slug ? [leg(c, n.morning, n.dayIndex + 1)] : []),
  ];
  const routes = await routeLegs(nights.flatMap((n) => n.candidates.flatMap((c) => legsFor(n, c))));
  let usesEstimates = false;
  const cost = (n: Night, c: Place) =>
    legsFor(n, c).reduce((sum, l) => {
      const r: RouteResult | undefined = routes.get(legRequestId(l));
      if (r?.verification === "demo") usesEstimates = true;
      return sum + (r?.durationMin ?? Infinity);
    }, 0);

  // Fewest minutes overall, where each change of stay adds CHECKOUT_MINUTES.
  const table = nights.map((n) => n.candidates.map((c) => ({ place: c, minutes: cost(n, c) })));
  const best: { total: number; prev: number }[][] = [];
  table.forEach((options, i) => {
    best[i] = options.map((o) => {
      if (i === 0 || !table[i - 1].length) return { total: o.minutes, prev: -1 };
      let pick = { total: Infinity, prev: -1 };
      table[i - 1].forEach((p, j) => {
        const total = best[i - 1][j].total + o.minutes + (p.place.slug === o.place.slug ? 0 : CHECKOUT_MINUTES);
        if (total < pick.total) pick = { total, prev: j };
      });
      return pick;
    });
  });
  const picks: number[] = new Array(nights.length).fill(-1);
  for (let i = nights.length - 1, j = -1; i >= 0; i--) {
    if (!table[i].length) continue;
    if (j === -1) j = best[i].reduce((m, b, k, all) => (b.total < all[m].total ? k : m), 0);
    picks[i] = j;
    j = best[i][j].prev;
  }

  const result: StayNight[] = [];
  nights.forEach((n, i) => {
    if (picks[i] === -1) return;
    const chosen = table[i][picks[i]];
    const cur = currentStays[i] ? table[i].find((o) => o.place.slug === currentStays[i]!.slug) : undefined;
    result.push({
      dayIndex: n.dayIndex,
      slug: chosen.place.slug,
      name: chosen.place.name,
      travelMin: chosen.minutes,
      current: cur ? { slug: cur.place.slug, name: cur.place.name, travelMin: cur.minutes } : null,
      locked: Boolean(trip.days[n.dayIndex].stay),
    });
  });

  if (result.some((n) => !Number.isFinite(n.travelMin) || (n.current && !Number.isFinite(n.current.travelMin)))) {
    notes.push("Some journeys couldn't be routed, so those nights weren't compared on travel time.");
  }
  if (result.some((n) => n.locked)) notes.push("Nights where you picked the stay yourself are kept.");
  if (nights.some((n) => !n.evening && !n.morning)) notes.push("Days without stops keep their current stay.");

  const finite = (m: number) => (Number.isFinite(m) ? m : 0);
  const suggestedStays: (NightStay | null)[] = trip.days.map((_, i) => {
    const n = result.find((r) => r.dayIndex === i);
    return n ? { slug: n.slug, chosen: true } : null;
  });
  return {
    nights: result,
    suggested: { travelMin: Math.round(result.reduce((a, n) => a + finite(n.travelMin), 0)), changes: stayChanges(suggestedStays) },
    current: {
      travelMin: Math.round(result.reduce((a, n) => a + finite(n.current?.travelMin ?? 0), 0)),
      changes: stayChanges(currentStays),
    },
    checkoutMinutes: CHECKOUT_MINUTES,
    usesEstimates,
    notes,
  };
}
