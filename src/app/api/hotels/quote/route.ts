import { quoteTripHotels } from "@/features/hotels/service";
import { handler, json, parseBody } from "@/lib/api/http";
import { stayRequestSchema } from "@/lib/validation/api";

/** Dated hotel quotes for a trip. Missing credentials or dates return no quotes, never a zero price. */
export const POST = handler(async (request: Request) => {
  const { trip } = await parseBody(request, stayRequestSchema);
  return json(await quoteTripHotels(trip));
});
