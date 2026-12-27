import "server-only";
import { z } from "zod";
import { computeBudget } from "@/features/budget/compute";
import { quoteTripHotels } from "@/features/hotels/service";
import { getNearby, getPlace, getPlaces, listCountries, listPlaces, liveCountryNames, searchPlaces } from "@/features/destinations/catalog";
import { planTrip as planDraftTrip } from "@/features/planning/engine";
import { isExcluded } from "@/features/planning/preferences";
import { diningSuggestions, researchFindingsFor } from "@/features/research";
import { researchLocation } from "@/features/research/live";
import { isPinnedStop, preserveTravellerNotes } from "@/features/itineraries/preserve";
import { buildDayTimeline, formatClock, parseInstructions, visitLength, type DayTimeline, type TimelineItem } from "@/features/itineraries/timeline";
import { EXCLUSIONS, EXPERIENCE_TYPES } from "@/types/domain";
import { dayDate, deriveLegs, legRequestId, roomsFor, tripSlugs } from "@/features/itineraries/operations";
import { loadTripPlaces, planTrip } from "@/features/itineraries/server";
import { suggestStays } from "@/features/itineraries/stay-planner";
import { resolveStays } from "@/features/itineraries/stays";
import { TRAVEL_MODES, type Trip } from "@/features/itineraries/types";
import { resolvePlace, searchOpenData } from "@/features/destinations/open-data";
import { getRoute, toRoutePoint } from "@/features/routing/service";
import { haversineKm } from "@/lib/geo";
import { formatPriceRange } from "@/lib/money";
import { formatDuration, formatMonths } from "@/lib/units";
import { uid } from "@/lib/utils";
import { CATEGORIES, type CurrencyCode } from "@/types/domain";
import { suggestOrder, travelWarnings } from "./order";
import type { AssistantProposal } from "./types";

export interface ToolContext {
  trip: Trip | null;
  currency: CurrencyCode;
}

export interface ToolOutcome {
  /** JSON-serialisable result handed back to the model. */
  result: unknown;
  /** One-line description for the UI trace. */
  summary: string;
  proposal?: AssistantProposal;
  /** Several related changes, each confirmed separately. */
  proposals?: AssistantProposal[];
}

interface ToolDef<S extends z.ZodType> {
  name: string;
  description: string;
  input: S;
  run: (input: z.infer<S>, ctx: ToolContext) => Promise<ToolOutcome>;
}

const tool = <S extends z.ZodType>(def: ToolDef<S>) => def;

const slugSchema = z.string().min(1).max(80).describe("Place slug from search_destinations, e.g. 'lauterbrunnen'");

function requireTrip(ctx: ToolContext): Trip {
  if (!ctx.trip) throw new ToolError("No trip is open. Ask the user to create or select a trip first.");
  return ctx.trip;
}

const dayNumber = (what: string) => z.number().int().min(1).max(60).describe(`1-based day number ${what}`);

function requireDay(trip: Trip, day_number: number) {
  const day = trip.days[day_number - 1];
  if (!day) throw new ToolError(`The trip has ${trip.days.length} days; there is no day ${day_number}.`);
  return day;
}

/** Finds a stop by place slug, optionally on a given day; ambiguous or missing stops are reported to the model. */
function locateStop(trip: Trip, slug: string, day_number?: number) {
  const hits = trip.days.flatMap((d, dayIndex) =>
    d.stops.flatMap((stop, index) =>
      stop.placeSlug === slug && (day_number === undefined || dayIndex === day_number - 1) ? [{ stop, dayIndex, index }] : [],
    ),
  );
  if (hits.length === 0)
    throw new ToolError(
      `'${slug}' is not a stop${day_number ? ` on day ${day_number}` : " in the trip"}. Use get_itinerary for the stops.`,
    );
  if (hits.length > 1)
    throw new ToolError(`'${slug}' is on days ${hits.map((h) => h.dayIndex + 1).join(" and ")}. Say which day with day_number.`);
  return hits[0];
}

async function placeName(slug: string) {
  return (await resolvePlace(slug).catch(() => undefined))?.name ?? slug;
}

export class ToolError extends Error {}

export const TOOLS = [
  tool({
    name: "search_destinations",
    description: `Search for places by name, category or proximity. Searches ATLAS's curated catalogue (${liveCountryNames()}) first; for a name search it also returns places from Wikipedia (curated: false) that ATLAS hasn't curated, which can still be added to trips and routed. Only places returned here exist in the app. Try short names ("Rigi", not "Mount Rigi near Lucerne").`,
    input: z.object({
      query: z.string().max(100).optional().describe("Free-text name or keyword"),
      category: z.enum(CATEGORIES).optional(),
      near_slug: z.string().max(80).optional().describe("Only return places within radius_km of this place"),
      radius_km: z.number().min(1).max(300).optional(),
      limit: z.number().int().min(1).max(15).optional(),
    }),
    async run({ query, category, near_slug, radius_km = 40, limit = 8 }) {
      const anchor = near_slug ? getPlace(near_slug) : undefined;
      if (near_slug && !anchor) throw new ToolError(`Unknown place '${near_slug}'.`);
      let results = searchPlaces({ q: query, categories: category ? [category] : undefined, limit: Infinity });
      if (anchor) {
        results = results
          .filter((p) => p.slug !== anchor.slug && haversineKm(anchor.coordinates, p.coordinates) <= radius_km)
          .sort((a, b) => haversineKm(anchor.coordinates, a.coordinates) - haversineKm(anchor.coordinates, b.coordinates));
      }
      const places: Record<string, unknown>[] = results.slice(0, limit).map((p) => ({
        slug: p.slug,
        name: p.name,
        curated: true,
        kind: p.kind,
        category: p.category,
        region: p.region,
        summary: p.summary,
        ...(anchor ? { straight_line_km: Math.round(haversineKm(anchor.coordinates, p.coordinates) * 10) / 10 } : {}),
      }));
      let openDataNote: string | undefined;
      if (query && query.trim().length >= 3 && places.length < Math.min(limit, 3)) {
        const curated = new Set(listPlaces().map((p) => p.facts.wikidataId));
        try {
          const extra = await searchOpenData(query.trim(), Math.min(5, limit - places.length), curated);
          for (const p of extra) {
            if (category && p.category !== category) continue;
            if (anchor && haversineKm(anchor.coordinates, p.coordinates) > radius_km) continue;
            places.push({
              slug: p.slug,
              name: p.name,
              curated: false,
              kind: p.kind,
              category: p.category,
              description: p.summary,
              ...(anchor ? { straight_line_km: Math.round(haversineKm(anchor.coordinates, p.coordinates) * 10) / 10 } : {}),
            });
          }
          if (extra.length) openDataNote = "curated: false places come from Wikipedia: no visit length, season, tips or prices.";
        } catch (e) {
          console.warn("[ai] open-data search failed:", (e as Error).message);
          openDataNote = "Wikipedia search is unavailable right now, so only curated places were searched.";
        }
      }
      return {
        result: { count: places.length, places, ...(openDataNote ? { note: openDataNote } : {}) },
        summary: `Searched${query ? ` “${query}”` : ""}${category ? ` ${category}` : ""}${anchor ? ` near ${anchor.name}` : ""} → ${places.length} result${places.length === 1 ? "" : "s"}`,
      };
    },
  }),

  tool({
    name: "get_destination_details",
    description:
      "Curated details for one place: summary, highlights, Wikidata facts, best season, suggested visit length, admission guidance (estimates with source and date) and how to get there.",
    input: z.object({ slug: slugSchema }),
    async run({ slug }, ctx) {
      const p = await resolvePlace(slug);
      if (!p) throw new ToolError(`Unknown place '${slug}'. Use search_destinations to find valid slugs.`);
      return {
        result: {
          slug: p.slug,
          curated: !p.openData,
          ...(p.openData ? { note: "Open-data place from Wikipedia/Wikidata: no curated visit length, season, tips or prices." } : {}),
          name: p.name,
          kind: p.kind,
          category: p.category,
          region: p.region,
          summary: p.summary,
          highlights: p.highlights,
          facts: {
            elevation_m: p.facts.elevationM ?? null,
            population: p.facts.population ?? null,
            population_year: p.facts.populationYear ?? null,
            source: `Wikidata ${p.facts.wikidataId}`,
          },
          recommended_visit: p.recommendedDuration?.label ?? null,
          best_months: p.bestSeason ? formatMonths(p.bestSeason.months) : null,
          season_note: p.bestSeason?.note ?? null,
          getting_there: p.gettingThere,
          tips: p.tips,
          admission: p.admission.map((a) => ({
            label: a.label,
            price: formatPriceRange(a, ctx.currency),
            confidence: a.confidence,
            as_of: a.asOf ?? null,
            source: a.sourceUrl ?? null,
          })),
          nearby: getNearby(p.slug, 5, 40).map((n) => ({
            slug: n.slug,
            name: n.name,
            straight_line_km: Math.round(n.distanceKm * 10) / 10,
          })),
          note: "Opening hours are not stored in ATLAS; direct the user to the operator's website.",
        },
        summary: `Looked up ${p.name}`,
      };
    },
  }),

  tool({
    name: "get_route",
    description:
      "Route between two catalogue places. Returns duration, distance, transfers, departure/arrival (for timetable data), whether the result is live or a demo estimate, and fare/cost guidance with its confidence.",
    input: z.object({
      from_slug: slugSchema,
      to_slug: slugSchema,
      mode: z.enum(TRAVEL_MODES).optional(),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe("Travel date YYYY-MM-DD. For a leg of the user's trip, pass that day's date from get_itinerary."),
    }),
    async run({ from_slug, to_slug, mode = "transit", date }, ctx) {
      const [from, to] = await Promise.all([toRoutePoint(from_slug), toRoutePoint(to_slug)]);
      if (!from || !to) throw new ToolError("Unknown place slug. Use search_destinations first.");
      const r = await getRoute({ from, to, mode, date: date ?? null });
      const price = r.fare ?? r.costEstimate;
      return {
        result: {
          from: from.name,
          to: to.name,
          mode: r.mode,
          duration_min: r.durationMin,
          distance_km: r.distanceKm,
          transfers: r.transfers ?? null,
          departure: r.departure ?? null,
          arrival: r.arrival ?? null,
          services: r.sections?.filter((s) => s.kind === "ride").map((s) => `${s.label} ${s.from} → ${s.to}`) ?? [],
          verification: r.verification,
          schedule_basis: r.scheduleBasis ?? null,
          price: price ? { amount: formatPriceRange(price, ctx.currency), confidence: price.confidence, note: price.note ?? null } : null,
          provider: r.provider.name,
          notes: r.notes,
        },
        summary: `Routed ${from.name} → ${to.name} (${r.mode}, ${r.verification === "live" ? "live" : "demo"})`,
      };
    },
  }),

  tool({
    name: "get_itinerary",
    description: "The user's currently open trip: dates, travellers, days with stops in order, notes and per-leg travel modes.",
    input: z.object({}),
    async run(_input, ctx) {
      const trip = requireTrip(ctx);
      const places = await loadTripPlaces(trip);
      const stays = resolveStays(trip, (s) => places.get(s));
      const name = (slug: string) => places.get(slug)?.name ?? slug;
      return {
        result: {
          name: trip.name,
          start_date: trip.startDate,
          travellers: trip.travelers,
          preferences: trip.preferences ?? null,
          hotel_rooms: roomsFor(trip),
          hotel_rooms_set_by_user: trip.rooms !== undefined,
          default_mode: trip.defaultMode,
          days: trip.days.map((d, i) => ({
            day: i + 1,
            date: dayDate(trip, i),
            note: d.note ?? null,
            summary: d.summary ?? null,
            ai_note: d.aiNote ?? null,
            instructions: d.instructions ?? null,
            dining_note: d.diningNote ?? null,
            stops: d.stops.map((s) => ({
              slug: s.placeSlug,
              name: name(s.placeSlug),
              note: s.note ?? null,
              ai_note: s.aiNote ?? null,
              instructions: s.instructions ?? null,
              activities: s.activities ?? [],
            })),
            night_stay:
              i === trip.days.length - 1
                ? "none: the trip ends after this day"
                : stays[i]
                  ? { slug: stays[i]!.slug, name: name(stays[i]!.slug), picked_by_user: stays[i]!.chosen }
                  : "not known yet (the day has no stops to suggest a town from)",
          })),
          legs: deriveLegs(trip, stays).map((l) => ({ day: l.dayIndex + 1, kind: l.kind, from: l.fromSlug, to: l.toSlug, mode: l.mode })),
        },
        summary: `Read “${trip.name}”`,
      };
    },
  }),

  tool({
    name: "estimate_trip_budget",
    description:
      "Deterministic budget for the open trip. ATLAS calculates every total from recorded prices; do not invent ticket prices or recompute the total.",
    input: z.object({ style: z.enum(["budget", "mid", "comfortable", "premium"]).optional() }),
    async run({ style = "mid" }, ctx) {
      const trip = requireTrip(ctx);
      const [{ places, stays, routes }, hotels] = await Promise.all([planTrip(trip), quoteTripHotels(trip)]);
      const b = computeBudget({ trip, places, routes, currency: ctx.currency, style, stays, hotelQuotes: hotels.quotes });
      const round = (n: number) => Math.round(n);
      return {
        result: {
          currency: b.currency,
          style,
          total: round(b.total),
          per_person: round(b.perPerson),
          verified_total: round(b.verifiedTotal),
          estimated_total: round(b.estimatedTotal),
          user_entered_total: round(b.userTotal),
          nights: b.nights,
          travellers: b.travelers,
          categories: Object.fromEntries(Object.entries(b.categories).map(([k, c]) => [k, round(c.planned)])),
          known_subtotal: round(b.knownSubtotal),
          estimated_subtotal: round(b.estimatedSubtotal),
          completeness_percent: b.completeness,
          unpriced: b.unknownCosts.slice(0, 12),
          notes: [...b.notes, "Estimates are planning guidance, not quotes. Unpriced items are not zero."],
        },
        summary: `Estimated budget (${style})`,
      };
    },
  }),

  tool({
    name: "suggest_itinerary_order",
    description:
      "Suggests a more efficient stop order for the open trip (fewer straight-line kilometres, first stop and stops-per-day kept) and flags days with excessive travel. Creates a proposal the user can apply; nothing changes until they confirm.",
    input: z.object({}),
    async run(_input, ctx) {
      const trip = requireTrip(ctx);
      const places = new Map(getPlaces(tripSlugs(trip)).map((p) => [p.slug, p]));
      const days = trip.days.map((d) =>
        d.stops.flatMap((s) => {
          const p = places.get(s.placeSlug);
          return p ? [{ slug: p.slug, coordinates: p.coordinates, parentSlug: p.parentSlug }] : [];
        }),
      );
      const s = suggestOrder(days);
      const { legs, routes } = await planTrip(trip);
      const minutesByDay = trip.days.map(() => 0);
      for (const leg of legs) minutesByDay[leg.dayIndex] += routes.get(legRequestId(leg))?.durationMin ?? 0;
      const warnings = travelWarnings(minutesByDay).map((w) => w.message);
      const name = (slug: string) => places.get(slug)?.name ?? slug;
      const proposal: AssistantProposal | undefined = s.changed
        ? {
            id: uid("p"),
            type: "reorder",
            slugsByDay: s.slugsByDay,
            beforeKm: Math.round(s.beforeKm),
            afterKm: Math.round(s.afterKm),
            summary: s.slugsByDay.map((d, i) => `Day ${i + 1}: ${d.map(name).join(" → ") || "—"}`).join("\n"),
          }
        : undefined;
      return {
        result: {
          improvement_found: s.changed,
          straight_line_km_before: Math.round(s.beforeKm),
          straight_line_km_after: Math.round(s.afterKm),
          proposed_days: s.slugsByDay.map((d, i) => ({ day: i + 1, stops: d.map(name) })),
          travel_warnings: warnings,
          status: s.changed ? "Proposal shown to the user for confirmation; not applied." : "Current order is already efficient.",
        },
        summary: s.changed ? `Suggested a shorter order (${Math.round(s.beforeKm)} → ${Math.round(s.afterKm)} km)` : "Checked stop order",
        proposal,
      };
    },
  }),

  tool({
    name: "suggest_stays",
    description:
      "Suggests where to stay each night (town level) by comparing nearby curated towns on real routed travel time: the evening journey into the stay plus the next morning's journey out, with each change of stay counted as extra time. Nights the user picked are kept. Creates a proposal the user can apply; nothing changes until they confirm. Use it for questions like 'where should we stay?' or 'where should our base be?'.",
    input: z.object({}),
    async run(_input, ctx) {
      const trip = requireTrip(ctx);
      const plan = await suggestStays(trip);
      const changed = plan.nights.filter((n) => !n.locked && n.slug !== n.current?.slug);
      const proposal: AssistantProposal | undefined = changed.length
        ? {
            id: uid("p"),
            type: "set_stays",
            slugsByDay: trip.days.map((_, i) => plan.nights.find((n) => n.dayIndex === i)?.slug ?? null),
            summary: plan.nights.map((n) => `Night ${n.dayIndex + 1}: ${n.name}`).join("\n"),
            beforeMin: plan.current.travelMin + plan.current.changes * plan.checkoutMinutes,
            afterMin: plan.suggested.travelMin + plan.suggested.changes * plan.checkoutMinutes,
          }
        : undefined;
      return {
        result: {
          improvement_found: changed.length > 0,
          nights: plan.nights.map((n) => ({
            night: n.dayIndex + 1,
            suggested: n.name,
            current: n.current?.name ?? null,
            travel_min_suggested: Number.isFinite(n.travelMin) ? n.travelMin : null,
            travel_min_current: n.current && Number.isFinite(n.current.travelMin) ? n.current.travelMin : null,
            kept_because_user_picked: n.locked,
          })),
          stay_changes: { current: plan.current.changes, suggested: plan.suggested.changes },
          checkout_counted_as_min: plan.checkoutMinutes,
          some_times_are_estimates: plan.usesEstimates,
          notes: [
            ...plan.notes,
            "Stays are town-level. ATLAS has no hotel availability or live hotel prices; lodging costs are curated estimates.",
          ],
          status: changed.length ? "Proposal shown to the user for confirmation; not applied." : "Current stays are already the best fit.",
        },
        summary: changed.length ? `Suggested stays for ${changed.length} night${changed.length > 1 ? "s" : ""}` : "Checked where to stay",
        proposal,
      };
    },
  }),

  tool({
    name: "add_destination_to_trip",
    description:
      "Propose adding a place (curated or from Wikipedia, by slug from search_destinations) to the open trip. The change is shown to the user as a confirmation card and only applied if they accept.",
    input: z.object({
      slug: slugSchema,
      day_number: dayNumber("to add to; omit to append a new day").optional(),
      position: z.number().int().min(1).max(30).optional().describe("1-based position within the day; omit to add at the end"),
    }),
    async run({ slug, day_number, position }, ctx) {
      const trip = requireTrip(ctx);
      const p = await resolvePlace(slug);
      if (!p) throw new ToolError(`Unknown place '${slug}'. Use search_destinations to find valid slugs.`);
      if (day_number) requireDay(trip, day_number);
      const dayIndex = day_number ? day_number - 1 : null;
      const where = position && dayIndex !== null ? ` as stop ${position}` : "";
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "add_stop",
        placeSlug: p.slug,
        placeName: p.name,
        dayIndex,
        index: position && dayIndex !== null ? position - 1 : undefined,
        summary: dayIndex === null ? `Add ${p.name} on a new day ${trip.days.length + 1}` : `Add ${p.name} to day ${dayIndex + 1}${where}`,
      };
      return {
        result: { status: "Awaiting user confirmation; not applied yet.", proposal: proposal.summary },
        summary: proposal.summary,
        proposal,
      };
    },
  }),

  tool({
    name: "remove_stop",
    description:
      "Propose removing a stop from the open trip. Shown to the user as a confirmation card; nothing is removed unless they accept.",
    input: z.object({ slug: slugSchema, day_number: dayNumber("the stop is on (needed if the place is on several days)").optional() }),
    async run({ slug, day_number }, ctx) {
      const trip = requireTrip(ctx);
      const { stop, dayIndex } = locateStop(trip, slug, day_number);
      const name = await placeName(slug);
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "remove_stop",
        stopId: stop.id,
        placeSlug: slug,
        placeName: name,
        dayIndex,
        summary: `Remove ${name} from day ${dayIndex + 1}`,
      };
      return {
        result: { status: "Awaiting user confirmation; not applied yet.", proposal: proposal.summary },
        summary: proposal.summary,
        proposal,
      };
    },
  }),

  tool({
    name: "move_stop",
    description:
      "Propose moving an existing stop to another day and/or position (e.g. 'move Gornergrat to day 6'). Shown to the user as a confirmation card; nothing moves unless they accept.",
    input: z.object({
      slug: slugSchema,
      from_day_number: dayNumber("the stop is on now (needed if the place is on several days)").optional(),
      to_day_number: dayNumber("to move it to"),
      position: z.number().int().min(1).max(30).optional().describe("1-based position within the target day; omit for the end"),
    }),
    async run({ slug, from_day_number, to_day_number, position }, ctx) {
      const trip = requireTrip(ctx);
      const { stop, dayIndex } = locateStop(trip, slug, from_day_number);
      const target = requireDay(trip, to_day_number);
      const name = await placeName(slug);
      const sameDay = dayIndex === to_day_number - 1;
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "move_stop",
        stopId: stop.id,
        placeSlug: slug,
        placeName: name,
        toDayId: target.id,
        toDayIndex: to_day_number - 1,
        toIndex: position ? position - 1 : sameDay ? target.stops.length - 1 : target.stops.length,
        summary: sameDay
          ? `Move ${name} to position ${position ?? target.stops.length} on day ${to_day_number}`
          : `Move ${name} from day ${dayIndex + 1} to day ${to_day_number}${position ? ` (stop ${position})` : ""}`,
      };
      return {
        result: { status: "Awaiting user confirmation; not applied yet.", proposal: proposal.summary },
        summary: proposal.summary,
        proposal,
      };
    },
  }),

  tool({
    name: "move_day",
    description:
      "Propose moving a whole day (its stops and note) to another position, e.g. swapping which day Jungfraujoch happens. Dates follow the new order. Shown as a confirmation card; nothing changes unless the user accepts.",
    input: z.object({ day_number: dayNumber("to move"), to_day_number: dayNumber("it should become") }),
    async run({ day_number, to_day_number }, ctx) {
      const trip = requireTrip(ctx);
      const day = requireDay(trip, day_number);
      requireDay(trip, to_day_number);
      if (day_number === to_day_number) throw new ToolError("That day is already in that position.");
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "move_day",
        dayId: day.id,
        toIndex: to_day_number - 1,
        summary: `Make day ${day_number} the new day ${to_day_number}`,
      };
      return {
        result: { status: "Awaiting user confirmation; not applied yet.", proposal: proposal.summary },
        summary: proposal.summary,
        proposal,
      };
    },
  }),

  tool({
    name: "add_note",
    description:
      "Propose adding a note to a day, or to one stop on a day: reminders, booking instructions, weather plan B, places ATLAS can't add as stops. The note is appended to any existing note. Shown as a confirmation card; nothing changes unless the user accepts.",
    input: z.object({
      day_number: dayNumber("the note belongs to"),
      slug: slugSchema.optional().describe("Attach to this stop on that day instead of the day itself"),
      note: z.string().min(1).max(500),
      kind: z.enum(["personal", "ai", "instructions"]).optional(),
    }),
    async run({ day_number, slug, note, kind = "personal" }, ctx) {
      const trip = requireTrip(ctx);
      const day = requireDay(trip, day_number);
      const stop = slug ? locateStop(trip, slug, day_number).stop : null;
      const target = stop ? `${await placeName(stop.placeSlug)} (day ${day_number})` : `day ${day_number}`;
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "add_note",
        dayId: day.id,
        stopId: stop?.id ?? null,
        note: note.trim(),
        kind,
        summary: `${kind === "instructions" ? "Instruction" : "Note"} on ${target}: “${note.trim()}”`,
      };
      return {
        result: { status: "Awaiting user confirmation; not applied yet.", proposal: proposal.summary },
        summary: `Note on ${target}`,
        proposal,
      };
    },
  }),

  tool({
    name: "search_attractions",
    description: "Search catalogue attractions by name, category or parent destination. Honours the open trip's exclusions.",
    input: z.object({
      query: z.string().max(100).optional(),
      near_slug: z.string().max(80).optional(),
      limit: z.number().int().min(1).max(15).optional(),
    }),
    async run({ query, near_slug, limit = 8 }, ctx) {
      const results = searchPlaces({ q: query, limit: 30 }).filter((place) => place.kind === "attraction");
      const filtered = results.filter((place) => {
        if (near_slug && place.parentSlug !== near_slug && place.slug !== near_slug) {
          const parent = getPlace(near_slug);
          if (parent && place.region !== parent.region) return false;
        }
        if (ctx.trip?.preferences?.exclusions?.length) {
          return !isExcluded(place, { exclusions: ctx.trip.preferences.exclusions as never, startDate: ctx.trip.startDate });
        }
        return true;
      });
      return {
        result: {
          places: filtered.slice(0, limit).map((place) => ({
            slug: place.slug,
            name: place.name,
            category: place.category,
            region: place.region,
            religious: Boolean(place.religious),
            closed_until: place.closedUntil ?? null,
          })),
        },
        summary: `Searched attractions${query ? ` “${query}”` : ""} → ${Math.min(filtered.length, limit)}`,
      };
    },
  }),

  tool({
    name: "research_location",
    description:
      "Research a destination using stored briefs with source URLs and retrieval dates, and optionally fetch official tourism or attraction pages. Findings influence recommendations; they are not automatic stops. Never invent prices, hours or visitor statistics.",
    input: z.object({
      query: z.string().max(120).optional(),
      country: z.string().regex(/^[A-Za-z]{2}$/).optional(),
      fetch_official: z.boolean().optional(),
    }),
    async run({ query, country, fetch_official = true }, ctx) {
      const countries = country
        ? [country.toUpperCase()]
        : ctx.trip
          ? [...new Set([...getPlaces(tripSlugs(ctx.trip)).map((place) => place.countryCode)])]
          : ["AE"];
      const research = await researchLocation({ countries, query, fetchOfficial: fetch_official });
      return {
        result: research,
        summary: `Researched ${countries.join(", ")}${query ? ` for ${query}` : ""}`,
      };
    },
  }),

  tool({
    name: "compare_alternatives",
    description: "Compare two catalogue places on visit length, category, cost guidance, exclusions and research findings.",
    input: z.object({ slug_a: slugSchema, slug_b: slugSchema }),
    async run({ slug_a, slug_b }, ctx) {
      const [a, b] = await Promise.all([resolvePlace(slug_a), resolvePlace(slug_b)]);
      if (!a || !b) throw new ToolError("Both places must exist. Use search_destinations first.");
      const describe = (place: typeof a) => ({
        slug: place.slug,
        name: place.name,
        category: place.category,
        visit: place.recommendedDuration?.label ?? null,
        admission: place.admission.map((price) => ({ label: price.label, amount: price.amount, currency: price.currency, source: price.sourceUrl ?? null })),
        cost_category: place.costCategory ?? (place.admission.length ? "known" : "unknown"),
        excluded: ctx.trip?.preferences?.exclusions
          ? isExcluded(place, { exclusions: ctx.trip.preferences.exclusions as never, startDate: ctx.trip.startDate })
          : false,
        research: researchFindingsFor(place.slug, [place.countryCode]).map((finding) => finding.claim),
      });
      return { result: { a: describe(a), b: describe(b) }, summary: `Compared ${a.name} and ${b.name}` };
    },
  }),

  tool({
    name: "search_restaurants",
    description:
      "Suggest dining areas and meal experiences from research briefs. ATLAS does not store live restaurant menus, tables or prices, so this never invents a restaurant name.",
    input: z.object({ country: z.string().regex(/^[A-Za-z]{2}$/).optional() }),
    async run({ country }, ctx) {
      const countries = country
        ? [country.toUpperCase()]
        : ctx.trip
          ? [...new Set(getPlaces(tripSlugs(ctx.trip)).map((place) => place.countryCode))]
          : [];
      const areas = diningSuggestions(countries);
      return {
        result: {
          dining_areas: areas,
          note: "These are dining areas and experience types, not booked restaurants. Check current listings before recommending a specific venue.",
        },
        summary: `Found ${areas.length} dining area${areas.length === 1 ? "" : "s"}`,
      };
    },
  }),

  tool({
    name: "update_preference",
    description: "Propose updating the trip's explicit interests, exclusions or preferences. Never infer these from nationality or religion.",
    input: z.object({
      exclusions: z.array(z.enum(EXCLUSIONS)).optional(),
      preferences: z.array(z.enum(EXPERIENCE_TYPES)).optional(),
      first_visit: z.boolean().optional(),
    }),
    async run({ exclusions, preferences, first_visit }, ctx) {
      const trip = requireTrip(ctx);
      const next = {
        interests: trip.preferences?.interests ?? [],
        exclusions: exclusions ?? trip.preferences?.exclusions ?? [],
        preferences: preferences ?? trip.preferences?.preferences ?? [],
        firstVisit: first_visit ?? trip.preferences?.firstVisit,
        party: trip.preferences?.party,
      };
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "update_preferences",
        preferences: next,
        summary: `Update trip preferences${next.exclusions.length ? `; exclude ${next.exclusions.join(", ")}` : ""}`,
      };
      return { result: { status: "Awaiting user confirmation; not applied yet.", preferences: next }, summary: proposal.summary, proposal };
    },
  }),

  tool({
    name: "get_day_plan",
    description:
      "Read one day as a timed plan: check-out, visits with planned start/end and duration source, meals, free time, check-in, issues (opening hours, fixed times, instructions, overruns) and practical advice. Travel times here are planning buffers, not routed times; say so if you quote times.",
    input: z.object({ day_number: dayNumber("to read") }),
    async run({ day_number }, ctx) {
      const trip = requireTrip(ctx);
      requireDay(trip, day_number);
      const plan = planDay(trip, day_number - 1);
      return {
        result: {
          day: day_number,
          date: plan.date,
          pace: plan.pace,
          following_instructions: plan.instructions.applied,
          items: plan.items.map((item) => ({
            time: `${formatClock(item.start)}–${formatClock(item.end)}`,
            ...describeItem(item),
          })),
          issues: plan.conflicts.map((c) => c.message),
          advice: plan.tips.map((t) => t.text),
          spare_minutes_before_evening: spareMinutes(plan),
          travel_times: "Not routed in this summary; each leg uses a 30-minute planning buffer.",
        },
        summary: `Day ${day_number} plan: ${plan.items.filter((i) => i.type === "visit").length} visits, ${plan.conflicts.length} issues`,
      };
    },
  }),

  tool({
    name: "set_trip_instruction",
    description:
      "Propose a trip-wide traveller instruction, e.g. \"Don't schedule anything before 10 AM\", \"Prefer vegetarian restaurants\", \"Avoid religious attractions\". The planner schedules every day around it. Shown as a confirmation card.",
    input: z.object({ instruction: z.string().min(3).max(300) }),
    async run({ instruction }, ctx) {
      const trip = requireTrip(ctx);
      const text = instruction.trim();
      const parsed = parseInstructions([text]);
      const after = { ...trip, instructions: [trip.instructions, text].filter(Boolean).join("\n") };
      const affected = after.days.flatMap((_, i) =>
        planDay(after, i).conflicts.filter((c) => /instructions|before your/.test(c.message)).map((c) => `Day ${i + 1}: ${c.message}`),
      );
      const proposal: AssistantProposal = { id: uid("p"), type: "trip_instruction", instruction: text, summary: `Trip instruction: “${text}”` };
      return {
        result: {
          status: "Awaiting user confirmation; not applied yet.",
          understood_as: parsed.applied.length ? parsed.applied : ["Free-text guidance (no automatic schedule rule)"],
          stops_that_would_conflict: affected,
        },
        summary: proposal.summary,
        proposal,
      };
    },
  }),

  tool({
    name: "set_stop_time",
    description:
      "Propose a start time (HH:MM) and/or visit length in minutes for one stop. Pass null to let ATLAS schedule it again. Shown as a confirmation card.",
    input: z.object({
      slug: slugSchema,
      day_number: dayNumber("the stop is on (needed if the place is on several days)").optional(),
      start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
      duration_min: z.number().int().min(15).max(600).nullable().optional(),
    }),
    async run({ slug, day_number, start_time, duration_min }, ctx) {
      const trip = requireTrip(ctx);
      const { stop, dayIndex } = locateStop(trip, slug, day_number);
      if (start_time === undefined && duration_min === undefined) throw new ToolError("Give a start_time, a duration_min, or both.");
      const name = await placeName(slug);
      const parts = [
        start_time !== undefined ? (start_time ? `start at ${start_time}` : "let ATLAS pick the start") : "",
        duration_min !== undefined ? (duration_min ? `spend ${formatDuration(duration_min)}` : "use the guide length") : "",
      ].filter(Boolean);
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "set_timing",
        stopId: stop.id,
        placeSlug: slug,
        placeName: name,
        startTime: start_time,
        durationMin: duration_min,
        summary: `${name} (day ${dayIndex + 1}): ${parts.join(", ")}`,
      };
      return { result: { status: "Awaiting user confirmation; not applied yet.", proposal: proposal.summary }, summary: proposal.summary, proposal };
    },
  }),

  tool({
    name: "lighten_day",
    description:
      "Propose making a day more relaxed: adds a 'keep this day relaxed' instruction (shorter day, longer meals) and, when the day is busy, removing its lowest-priority stop that the traveller didn't add or book. Returns the trade-off.",
    input: z.object({ day_number: dayNumber("to lighten") }),
    async run({ day_number }, ctx) {
      const trip = requireTrip(ctx);
      const day = requireDay(trip, day_number);
      const plan = planDay(trip, day_number - 1);
      const visits = plan.items.filter((i): i is Extract<TimelineItem, { type: "visit" }> => i.type === "visit");
      const proposals: AssistantProposal[] = [];
      if (!plan.instructions.relaxed) {
        proposals.push({ id: uid("p"), type: "add_note", dayId: day.id, stopId: null, note: "Keep this day relaxed.", kind: "instructions", summary: `Instruction on day ${day_number}: “Keep this day relaxed.”` });
      }
      const droppable = visits
        .filter((v) => !v.fixed && !isPinnedStop(v.stop))
        .sort((a, b) => (b.place?.editorialPriority ?? 2) - (a.place?.editorialPriority ?? 2) || (a.place?.popularity ?? 0) - (b.place?.popularity ?? 0));
      const busy = visits.length >= 3 || plan.conflicts.some((c) => c.id.startsWith("overrun-"));
      const drop = busy ? droppable[0] : undefined;
      if (drop) {
        const name = drop.place?.name ?? drop.stop.placeSlug;
        proposals.push({ id: uid("p"), type: "remove_stop", stopId: drop.stop.id, placeSlug: drop.stop.placeSlug, placeName: name, dayIndex: day_number - 1, summary: `Remove ${name} from day ${day_number}` });
      }
      if (!proposals.length) throw new ToolError(`Day ${day_number} is already relaxed and has nothing ATLAS can safely drop.`);
      return {
        result: {
          status: "Awaiting user confirmation; not applied yet.",
          proposals: proposals.map((p) => p.summary),
          trade_off: drop
            ? `Dropping ${drop.place?.name ?? drop.stop.placeSlug} frees about ${formatDuration(drop.durationMin)} (${drop.durationSource === "guide" ? "catalogue guidance" : "estimate"}); it is the lowest-priority stop the traveller didn't add or book.`
            : "No stop removed; the day gets a later start, a later finish cap and longer meals.",
          kept: visits.filter((v) => v !== drop).map((v) => v.place?.name ?? v.stop.placeSlug),
        },
        summary: `Lighten day ${day_number}`,
        proposals,
      };
    },
  }),

  tool({
    name: "fit_extra_stop",
    description:
      "Find one more nearby attraction that fits the spare time on a day (respecting exclusions and instructions) and propose adding it next to the closest stop. Says so when nothing fits.",
    input: z.object({ day_number: dayNumber("to add to"), category: z.enum(CATEGORIES).optional() }),
    async run({ day_number, category }, ctx) {
      const trip = requireTrip(ctx);
      const day = requireDay(trip, day_number);
      const plan = planDay(trip, day_number - 1);
      const spare = spareMinutes(plan);
      const inTrip = new Set(tripSlugs(trip));
      const request = { exclusions: (trip.preferences?.exclusions ?? []) as never, startDate: dayDate(trip, day_number - 1) };
      const candidates = day.stops
        .flatMap((stop, index) => getNearby(stop.placeSlug, 8, 25).map((p) => ({ p, index })))
        .filter(({ p }) => p.kind === "attraction" && !inTrip.has(p.slug) && !isExcluded(p, request) && (!category || p.category === category))
        .filter(({ p }) => !(plan.instructions.avoidReligious && p.religious))
        .filter(({ p }) => visitLength({ id: "", placeSlug: p.slug }, p).minutes + 30 <= spare)
        .sort((a, b) => b.p.popularity - a.p.popularity);
      const pick = candidates[0];
      if (!pick) {
        return {
          result: { spare_minutes_before_evening: spare, fits: false, advice: "Nothing nearby fits the spare time. Suggest moving a stop to a lighter day or shortening one." },
          summary: `No room on day ${day_number}`,
        };
      }
      const length = visitLength({ id: "", placeSlug: pick.p.slug }, pick.p);
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "add_stop",
        placeSlug: pick.p.slug,
        placeName: pick.p.name,
        dayIndex: day_number - 1,
        index: pick.index + 1,
        summary: `Add ${pick.p.name} to day ${day_number} after ${getPlace(day.stops[pick.index].placeSlug)?.name ?? "the nearest stop"}`,
      };
      return {
        result: {
          status: "Awaiting user confirmation; not applied yet.",
          spare_minutes_before_evening: spare,
          suggestion: pick.p.name,
          distance_km_from_neighbour: Math.round(pick.p.distanceKm * 10) / 10,
          visit_length: `${formatDuration(length.minutes)} (${length.source === "guide" ? "catalogue guidance" : "estimate"})`,
          alternatives: candidates.slice(1, 4).map((c) => c.p.name),
        },
        summary: proposal.summary,
        proposal,
      };
    },
  }),

  tool({
    name: "replace_stop_nearby",
    description:
      "Propose swapping a stop for the most relevant nearby attraction not already in the trip (same day and position). Use for 'remove X and suggest something nearby'. Returns two proposals: remove and add.",
    input: z.object({ slug: slugSchema, day_number: dayNumber("the stop is on (needed if the place is on several days)").optional() }),
    async run({ slug, day_number }, ctx) {
      const trip = requireTrip(ctx);
      const { stop, dayIndex, index } = locateStop(trip, slug, day_number);
      if (stop.reservation?.confirmed) throw new ToolError(`${await placeName(slug)} has a confirmed booking; ask the traveller before replacing it.`);
      const inTrip = new Set(tripSlugs(trip));
      const request = { exclusions: (trip.preferences?.exclusions ?? []) as never, startDate: dayDate(trip, dayIndex) };
      const avoidReligious = parseInstructions([trip.instructions, trip.days[dayIndex].instructions]).avoidReligious;
      const alternative = getNearby(slug, 10, 30).find((p) => p.kind === "attraction" && !inTrip.has(p.slug) && !isExcluded(p, request) && !(avoidReligious && p.religious));
      if (!alternative) throw new ToolError("No suitable nearby attraction is in the catalogue. Suggest search_attractions instead.");
      const name = await placeName(slug);
      const proposals: AssistantProposal[] = [
        { id: uid("p"), type: "remove_stop", stopId: stop.id, placeSlug: slug, placeName: name, dayIndex, summary: `Remove ${name} from day ${dayIndex + 1}` },
        { id: uid("p"), type: "add_stop", placeSlug: alternative.slug, placeName: alternative.name, dayIndex, index, summary: `Add ${alternative.name} in its place (${Math.round(alternative.distanceKm * 10) / 10} km away)` },
      ];
      return {
        result: { status: "Awaiting user confirmation; not applied yet.", replace: name, with: alternative.name, why: alternative.summary, proposals: proposals.map((p) => p.summary) },
        summary: `Swap ${name} for ${alternative.name}`,
        proposals,
      };
    },
  }),

  tool({
    name: "regenerate_day",
    description: "Propose regenerating one day from the planning engine while preserving personal notes and traveller instructions. Substantial change; user confirmation required.",
    input: z.object({ day_number: dayNumber("to regenerate") }),
    async run({ day_number }, ctx) {
      const trip = requireTrip(ctx);
      requireDay(trip, day_number);
      const regenerated = preserveTravellerNotes(trip, regenerateTrip(trip));
      const next = {
        ...trip,
        days: trip.days.map((day, index) =>
          index === day_number - 1
            ? { ...regenerated.days[index], id: day.id, note: day.note, instructions: day.instructions }
            : day,
        ),
      };
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "replace_trip",
        trip: next,
        summary: `Regenerate day ${day_number}, keeping your notes and instructions`,
      };
      return { result: { status: "Awaiting user confirmation; not applied yet.", day: day_number }, summary: proposal.summary, proposal };
    },
  }),

  tool({
    name: "regenerate_trip",
    description: "Propose regenerating the whole trip from the stored preferences. Personal notes and traveller instructions are preserved. Substantial change; user confirmation required.",
    input: z.object({}),
    async run(_input, ctx) {
      const trip = requireTrip(ctx);
      const next = preserveTravellerNotes(trip, regenerateTrip(trip));
      const proposal: AssistantProposal = {
        id: uid("p"),
        type: "replace_trip",
        trip: next,
        summary: "Regenerate the trip, keeping your notes, instructions and exclusions",
      };
      return { result: { status: "Awaiting user confirmation; not applied yet." }, summary: proposal.summary, proposal };
    },
  }),
] as const;

/** A day's timed plan from catalogue data. Legs are left unrouted, so travel uses labelled buffers. */
function planDay(trip: Trip, dayIndex: number): DayTimeline {
  const stays = resolveStays(trip, getPlace);
  return buildDayTimeline({
    trip,
    dayIndex,
    place: getPlace,
    legs: deriveLegs(trip, stays).map((leg) => ({ leg })),
    stays,
    date: dayDate(trip, dayIndex),
  });
}

/** Minutes between the end of the day's activities and the evening cap. */
function spareMinutes(plan: DayTimeline): number {
  const cap = plan.instructions.latestEnd ?? (plan.pace === "relaxed" ? 18 * 60 : plan.pace === "packed" ? 20 * 60 + 30 : 19 * 60);
  const busy = plan.items.filter((i) => i.type === "visit" || i.type === "custom" || (i.type === "travel" && i.kind !== "to-stay") || (i.type === "meal" && i.meal === "lunch" && !i.withinStopId));
  const end = busy.length ? Math.max(...busy.map((i) => i.end)) : plan.instructions.earliestStart ?? 9 * 60;
  return Math.max(0, cap - end);
}

function describeItem(item: TimelineItem): Record<string, unknown> {
  switch (item.type) {
    case "visit":
      return {
        kind: "visit",
        name: item.place?.name ?? item.stop.placeSlug,
        slug: item.stop.placeSlug,
        duration_source: item.durationSource,
        fixed: item.fixed,
        booked: item.stop.reservation?.confirmed ?? false,
        completed: item.stop.completed ?? false,
        hours: item.hours?.label ?? "not recorded",
      };
    case "meal":
      return { kind: item.meal, near: item.near ?? null, suggestions: item.suggestions.map((s) => `${s.name} (${s.kind === "area" ? "dining area, sourced" : "traveller's pick"})`) };
    case "travel":
      return { kind: "travel", leg: item.kind, mode: item.mode };
    case "custom":
      return { kind: item.item.kind === "free" ? "free time" : "activity", title: item.item.title ?? null };
    case "evening":
      return { kind: "free evening", text: item.text };
    default:
      return { kind: item.type, stay: item.stayName };
  }
}

function regenerateTrip(trip: Trip): Trip {
  const places = listPlaces();
  const instructions = parseInstructions([trip.instructions]);
  const countries = [...new Set(getPlaces(tripSlugs(trip)).map((place) => place.countryCode))];
  const names = Object.fromEntries(listCountries().map((country) => [country.code, country.name]));
  const planned = planDraftTrip(
    {
      countries: countries.length ? countries : ["AE"],
      days: trip.days.length,
      startDate: trip.startDate,
      travelers: trip.travelers,
      mode: trip.defaultMode,
      pace: instructions.relaxed ? "relaxed" : instructions.packed ? "packed" : "balanced",
      interests: (trip.preferences?.interests ?? []) as never,
      exclusions: [...new Set([...(trip.preferences?.exclusions ?? []), ...(instructions.avoidReligious ? ["religious"] : [])])] as never,
      preferences: (trip.preferences?.preferences ?? []) as never,
      firstVisit: trip.preferences?.firstVisit,
      party: trip.preferences?.party,
    },
    places,
    names,
  );
  return planned.trip;
}

export type ToolName = (typeof TOOLS)[number]["name"];

export function toolJsonSchemas() {
  return TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: z.toJSONSchema(t.input, { target: "draft-7" }) as Record<string, unknown>,
  }));
}

export async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<ToolOutcome> {
  const def = TOOLS.find((t) => t.name === name);
  if (!def) return { result: { error: `Unknown tool ${name}` }, summary: `Unknown tool ${name}` };
  const parsed = (def.input as z.ZodType).safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { result: { error: "Invalid arguments", details: z.flattenError(parsed.error) }, summary: `${name}: invalid arguments` };
  }
  try {
    // The union of tool definitions can't express the input/run pairing, so dispatch through a widened signature.
    const run = def.run as (input: unknown, ctx: ToolContext) => Promise<ToolOutcome>;
    return await run(parsed.data, ctx);
  } catch (error) {
    const message = error instanceof ToolError ? error.message : "The tool failed. Tell the user the information is unavailable right now.";
    if (!(error instanceof ToolError)) console.error(`[ai] tool ${name} failed`, error);
    return { result: { error: message }, summary: `${name}: ${message}` };
  }
}
