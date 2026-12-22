import { getRoute, routingCapabilities, toRoutePoint } from "@/features/routing/service";
import { ApiError, handler, json, parseBody } from "@/lib/api/http";
import { routeRequestSchema } from "@/lib/validation/api";

/** Routes one itinerary leg. Endpoints are resolved server-side (curated or Wikidata coordinates). */
export const POST = handler(async (request: Request) => {
  const body = await parseBody(request, routeRequestSchema);
  const [from, to] = await Promise.all([toRoutePoint(body.fromSlug), toRoutePoint(body.toSlug)]);
  if (!from || !to) throw new ApiError(404, "Unknown origin or destination");
  if (from.slug === to.slug) throw new ApiError(400, "Origin and destination are the same");
  const route = await getRoute({ from, to, mode: body.mode, date: body.date ?? null });
  return json({ route });
});

export async function GET() {
  return Response.json({ capabilities: routingCapabilities() });
}
