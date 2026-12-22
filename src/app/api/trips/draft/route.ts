import { listCountries, listPlaces } from "@/features/destinations/catalog";
import { planTripWithRoutes } from "@/features/planning/hydrate";
import { ApiError, handler, json, parseBody } from "@/lib/api/http";
import { draftRequestSchema } from "@/lib/validation/api";

/** Builds a first-draft trip from the Plan a trip answers. Never saves anything. */
export const POST = handler(async (request: Request) => {
  const answers = await parseBody(request, draftRequestSchema);
  const countries = listCountries();
  const live = new Set(countries.filter((c) => c.status === "live").map((c) => c.code));
  const unknown = answers.countries.filter((c) => !live.has(c.toUpperCase()));
  if (unknown.length) throw new ApiError(400, `ATLAS doesn't cover ${unknown.join(", ")} yet.`);
  const names = Object.fromEntries(countries.map((c) => [c.code, c.name]));
  const planned = await planTripWithRoutes(answers, listPlaces(), names);
  return json({
    trip: { ...planned.trip, planningMode: "standard", instructions: answers.instructions || planned.trip.instructions },
    warnings: planned.warnings,
    assumptions: planned.assumptions,
    quality: {
      score: planned.quality.score,
      emptyDays: planned.quality.emptyDays,
      stayChanges: planned.quality.stayChanges,
      totalTravelMin: planned.quality.totalTravelMin,
    },
  });
});
