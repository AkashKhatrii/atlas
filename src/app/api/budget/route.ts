import { computeBudget } from "@/features/budget/compute";
import { planTrip } from "@/features/itineraries/server";
import { handler, json, parseBody } from "@/lib/api/http";
import { budgetRequestSchema } from "@/lib/validation/api";

/** Server-side budget estimate for a trip (used by the assistant and API clients). */
export const POST = handler(async (request: Request) => {
  const { trip, currency, style } = await parseBody(request, budgetRequestSchema);
  const { places, stays, routes } = await planTrip(trip);
  return json({ budget: computeBudget({ trip, places, routes, currency, style, stays }) });
});
