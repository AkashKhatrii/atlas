import type { NextRequest } from "next/server";
import { destinationRepository } from "@/features/destinations/repository";
import { handler, json } from "@/lib/api/http";
import { destinationsQuerySchema } from "@/lib/validation/api";

export const GET = handler(async (request: NextRequest) => {
  const params = destinationsQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const places = await destinationRepository.list(params);
  return json({ places }, { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=86400" } });
});
