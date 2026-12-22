"use client";

import { keepPreviousData, queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { Category, Country } from "@/types/domain";
import { isOpenDataSlug, toSummary, type PlaceDetail, type PlaceSummary } from "./summary";

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export function usePlaces() {
  return useQuery({
    queryKey: ["places"],
    queryFn: ({ signal }) => getJson<{ places: PlaceSummary[] }>("/api/destinations", signal).then((d) => d.places),
    staleTime: Infinity,
  });
}

const placeDetailQuery = (slug: string) =>
  queryOptions({
    queryKey: ["place", slug],
    queryFn: ({ signal }) => getJson<PlaceDetail>(`/api/destinations/${slug}`, signal),
    staleTime: Infinity,
  });

/**
 * Curated places by slug, plus any open-data places among `withSlugs` (e.g. a trip's stops),
 * which are fetched individually because they aren't in the catalogue.
 */
export function usePlaceIndex(withSlugs: readonly (string | null | undefined)[] = []) {
  const { data } = usePlaces();
  const openSlugs = [...new Set(withSlugs.filter(isOpenDataSlug))].sort();
  const openPlaces = useQueries({
    queries: openSlugs.map((slug) => placeDetailQuery(slug)),
    combine: (results) => results.flatMap((r) => (r.data ? [toSummary(r.data.place)] : [])),
  });
  const openKey = openPlaces.map((p) => p.slug).join(",");
  return useMemo(
    () => new Map([...(data ?? []), ...openPlaces].map((p) => [p.slug, p])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openPlaces is rebuilt each render; openKey captures it
    [data, openKey],
  );
}

export function usePlaceDetail(slug: string | null) {
  return useQuery({ ...placeDetailQuery(slug ?? ""), enabled: Boolean(slug) });
}

/** Full details (hours, durations, admission, nearby) for many places, keyed by slug. Entries appear as they load. */
export function usePlaceDetails(slugs: readonly string[]) {
  const unique = [...new Set(slugs)].sort();
  const details = useQueries({
    queries: unique.map((slug) => placeDetailQuery(slug)),
    combine: (results) => results.flatMap((r) => (r.data ? [r.data] : [])),
  });
  const key = details.map((d) => d.place.slug).join(",");
  return useMemo(
    () => new Map(details.map((d) => [d.place.slug, d])),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- details is rebuilt each render; key captures it
    [key],
  );
}

export function useCountries() {
  return useQuery({
    queryKey: ["countries"],
    queryFn: ({ signal }) =>
      getJson<{ countries: (Country & { placeCount: number })[] }>("/api/countries", signal).then((d) => d.countries),
    staleTime: Infinity,
  });
}

export function searchQuery(q: string, categories: Category[]) {
  const params = new URLSearchParams({ q });
  if (categories.length) params.set("categories", categories.join(","));
  return queryOptions({
    queryKey: ["search", q, categories],
    queryFn: ({ signal }) => getJson<{ places: PlaceSummary[]; countries: Country[] }>(`/api/search?${params}`, signal),
    staleTime: 5 * 60_000,
  });
}

export function useSearch(q: string, categories: Category[]) {
  return useQuery({ ...searchQuery(q, categories), enabled: q.trim().length > 0, placeholderData: keepPreviousData });
}

/** Places ATLAS hasn't curated, from Wikipedia. Slower than catalogue search, so it's a separate request. */
export function openDataSearchQuery(q: string, categories: Category[]) {
  const params = new URLSearchParams({ q });
  if (categories.length) params.set("categories", categories.join(","));
  return queryOptions({
    queryKey: ["search-open-data", q, categories],
    queryFn: ({ signal }) => getJson<{ places: PlaceSummary[] }>(`/api/search/open-data?${params}`, signal).then((d) => d.places),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

export function useOpenDataSearch(q: string, categories: Category[] = []) {
  return useQuery({ ...openDataSearchQuery(q, categories), enabled: q.trim().length >= 3 });
}
