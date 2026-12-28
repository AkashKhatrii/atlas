import "server-only";
import { z } from "zod";
import { listPlaces } from "@/features/destinations/catalog";
import type { Trip } from "@/features/itineraries/types";
import {
  applyMissingPlaces,
  extraCandidates,
  headlineMissingPlaces,
  mergeMissingExtras,
  tripPace,
  type MissingFitResult,
  type MissingPlace,
} from "@/features/planning/missing-places";
import type { Place } from "@/types/domain";
import { AiPlannerError, completeJson, resolveLiveEngine, type LiveAiEngine } from "./llm";
import { bestPlanningModel, isPlanningProvider, resolvePlanningModel } from "./planning-models";

const extrasSchema = z.object({
  places: z
    .array(
      z.object({
        slug: z.string().min(1).max(80),
        why: z.string().min(1).max(240),
      }),
    )
    .max(6),
});

const placementsSchema = z.object({
  placements: z.array(
    z.object({
      slug: z.string().min(1).max(80),
      dayIndex: z.number().int().min(0).max(59),
      dropSlug: z.string().min(1).max(80).optional(),
    }),
  ),
});

function planningTarget(trip: Trip): { engine: LiveAiEngine; model: string } | null {
  const saved = trip.aiPlan?.engine;
  if (saved && isPlanningProvider(saved)) {
    const live = resolveLiveEngine(saved);
    if (live) {
      const model = resolvePlanningModel(saved, trip.aiPlan?.model) ?? bestPlanningModel(saved);
      return { engine: live.engine, model };
    }
  }
  const live = resolveLiveEngine();
  if (!live || !isPlanningProvider(live.engine)) return live ? { engine: live.engine, model: live.model } : null;
  return { engine: live.engine, model: bestPlanningModel(live.engine) };
}

function extrasTarget(): { engine: LiveAiEngine; model: string } | null {
  const live = resolveLiveEngine();
  return live ? { engine: live.engine, model: live.model } : null;
}

export async function listMissingPlaces(
  trip: Trip,
  { extras = true, signal, places = listPlaces() }: { extras?: boolean; signal?: AbortSignal; places?: Place[] } = {},
): Promise<{
  places: MissingPlace[];
  extras: boolean;
}> {
  const headlines = headlineMissingPlaces(trip, places);
  const target = extras ? extrasTarget() : null;
  if (!target) return { places: headlines, extras: false };
  const candidates = extraCandidates(trip, places, headlines);
  if (!candidates.length) return { places: headlines, extras: true };
  try {
    const result = await completeJson(
      {
        system:
          "You choose extra must-visit catalogue places a trip left out. Reply with JSON only: {\"places\":[{\"slug\":\"...\",\"why\":\"one short reason\"}]}. Use only the candidate slugs. At most 6 places. Skip places already listed as headline sights.",
        user: JSON.stringify({
          overnightCities: trip.days.map((day) => day.stay).filter(Boolean),
          stops: trip.days.flatMap((day) => day.stops.map((stop) => stop.placeSlug)),
          exclusions: trip.preferences?.exclusions ?? [],
          headlines: headlines.map((place) => place.slug),
          candidates,
        }),
        engine: target.engine,
        model: target.model,
        maxTokens: 1200,
        timeoutMs: 20_000,
        effort: "low",
        signal,
      },
      (raw) => extrasSchema.parse(raw),
    );
    return { places: mergeMissingExtras(headlines, result.data.places, trip, places), extras: true };
  } catch (error) {
    if (error instanceof AiPlannerError && error.code === "aborted") throw error;
    // Headline sights still belong on the trip page when the extra-place call fails.
    return { places: headlines, extras: false };
  }
}

export async function fitMissingPlaces(
  trip: Trip,
  slugs: string[],
  { signal, places = listPlaces() }: { signal?: AbortSignal; places?: Place[] } = {},
): Promise<MissingFitResult> {
  const target = planningTarget(trip);
  if (!target) throw new AiPlannerError("unavailable", "Adding places needs a configured AI provider.");
  const bySlug = new Map(places.map((place) => [place.slug, place]));
  const chosen = slugs.filter((slug) => bySlug.has(slug));
  if (!chosen.length) {
    return { trip, added: [], dropped: [], rejected: slugs.map((slug) => ({ slug, name: slug, why: "That place is not in the catalogue." })) };
  }
  const result = await completeJson(
    {
      system:
        "You fit chosen places onto an existing trip. Keep every overnight city. Choose the day and order for each place. Drop another stop only when the day would otherwise be too full. Never drop a user-added stop or a confirmed booking. Reply with JSON only: {\"placements\":[{\"slug\":\"...\",\"dayIndex\":0,\"dropSlug\":\"optional\"}]}.",
      user: JSON.stringify({
        pace: tripPace(trip),
        instructions: trip.instructions ?? "",
        days: trip.days.map((day, dayIndex) => ({
          dayIndex,
          stay: day.stay ?? null,
          stops: day.stops.map((stop) => ({
            slug: stop.placeSlug,
            userAdded: Boolean(stop.userAdded),
            confirmed: Boolean(stop.reservation?.confirmed),
          })),
        })),
        add: chosen.map((slug) => {
          const place = bySlug.get(slug)!;
          return { slug, name: place.name, parentSlug: place.parentSlug ?? null };
        }),
      }),
      engine: target.engine,
      model: target.model,
      maxTokens: 1600,
      timeoutMs: 60_000,
      effort: "medium",
      signal,
    },
    (raw) => placementsSchema.parse(raw),
  );
  const allowed = new Set(chosen);
  const placements = result.data.placements.filter((placement) => allowed.has(placement.slug));
  for (const slug of chosen) {
    if (!placements.some((placement) => placement.slug === slug)) {
      placements.push({ slug, dayIndex: 0 });
    }
  }
  return applyMissingPlaces(trip, places, { placements });
}
