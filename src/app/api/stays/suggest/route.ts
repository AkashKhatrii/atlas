import { suggestStays } from "@/features/itineraries/stay-planner";
import { handler, json, parseBody } from "@/lib/api/http";
import { stayRequestSchema } from "@/lib/validation/api";

/** Compares nearby towns for each night by routed travel time and suggests where to stay. Never changes the trip. */
export const POST = handler(async (request: Request) => {
  const { trip } = await parseBody(request, stayRequestSchema);
  return json({ plan: await suggestStays(trip) });
});
