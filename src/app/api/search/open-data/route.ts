import type { NextRequest } from "next/server";
import { listPlaces } from "@/features/destinations/catalog";
import { searchOpenData } from "@/features/destinations/open-data";
import { ApiError, handler, json } from "@/lib/api/http";
import { searchQuerySchema } from "@/lib/validation/api";

/** Places ATLAS hasn't curated, found via Wikipedia (only articles with coordinates). */
export const GET = handler(async (request: NextRequest) => {
  const { q, limit, categories } = searchQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  if (q.length < 3) return json({ places: [] });
  const curated = new Set(listPlaces().map((p) => p.facts.wikidataId));
  try {
    const places = await searchOpenData(q, Math.min(limit, 8), curated);
    return json(
      { places: categories?.length ? places.filter((p) => categories.includes(p.category)) : places },
      { headers: { "Cache-Control": "public, max-age=600" } },
    );
  } catch (e) {
    console.warn("[search] Wikipedia search failed:", (e as Error).message);
    throw new ApiError(502, "Wikipedia search is unavailable right now.");
  }
});
