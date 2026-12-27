import { computeBudget } from "@/features/budget/compute";
import { quoteTripHotels } from "@/features/hotels/service";
import { planTrip } from "@/features/itineraries/server";
import { handler, json, parseBody } from "@/lib/api/http";
import { budgetRequestSchema } from "@/lib/validation/api";

/** Server-side budget estimate for a trip (used by the assistant and API clients). */
export const POST = handler(async (request: Request) => {
  const { trip, currency, style } = await parseBody(request, budgetRequestSchema);
  const [{ places, stays, routes }, hotels] = await Promise.all([planTrip(trip), quoteTripHotels(trip)]);
  return json({ budget: computeBudget({ trip, places, routes, currency, style, stays, hotelQuotes: hotels.quotes }) });
});
