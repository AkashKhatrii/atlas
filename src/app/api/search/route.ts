import type { NextRequest } from "next/server";
import { listCountries } from "@/features/destinations/catalog";
import { destinationRepository } from "@/features/destinations/repository";
import { handler, json } from "@/lib/api/http";
import { normalize } from "@/lib/utils";
import { searchQuerySchema } from "@/lib/validation/api";

export const GET = handler(async (request: NextRequest) => {
  const { q, limit, ...filter } = searchQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const places = q ? await destinationRepository.search(q, { ...filter, limit }) : [];
  const term = normalize(q);
  const countries = term
    ? listCountries()
        .filter((c) => normalize(c.name).startsWith(term))
        .slice(0, 3)
    : [];
  return json({ places, countries });
});
