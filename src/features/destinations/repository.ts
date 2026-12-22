import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/config/env";
import type { Category, Place } from "@/types/domain";
import * as catalog from "./catalog";
import { openDataDetail } from "./open-data";
import { toSummary, type PlaceDetail, type PlaceSummary } from "./summary";

/**
 * Server-side destination data access. The static catalogue is the default;
 * set DESTINATIONS_SOURCE=supabase to read the seeded `place_catalog` view.
 */
export interface DestinationRepository {
  list(filter: { country?: string; categories?: Category[] }): Promise<PlaceSummary[]>;
  search(q: string, filter: { country?: string; categories?: Category[]; limit?: number }): Promise<PlaceSummary[]>;
  detail(slug: string): Promise<PlaceDetail | null>;
}

/** Search, detail and nearby logic over any list of places. */
function repositoryOver(load: () => Promise<Place[]>): DestinationRepository {
  return {
    async list({ country, categories }) {
      return catalog.searchPlaces({ country, categories, limit: 1000 }, await load()).map(toSummary);
    },
    async search(q, { country, categories, limit }) {
      return catalog.searchPlaces({ q, country, categories, limit }, await load()).map(toSummary);
    },
    async detail(slug) {
      const places = await load();
      const place = places.find((p) => p.slug === slug);
      if (!place) return openDataDetail(slug, places);
      const parent = place.parentSlug ? places.find((p) => p.slug === place.parentSlug) : undefined;
      return {
        place,
        parent: parent ? toSummary(parent) : null,
        children: catalog.getChildren(slug, places).map(toSummary),
        nearby: catalog
          .getNearby(slug, 8, 80, places)
          .filter((p) => p.slug !== place.parentSlug && p.parentSlug !== slug)
          .slice(0, 6)
          .map((p) => ({ ...toSummary(p), distanceKm: p.distanceKm })),
      };
    },
  };
}

const staticRepository = repositoryOver(async () => catalog.listPlaces());

/** The catalogue is small (tens of places), so it is loaded whole and cached briefly. */
function supabaseRepository(): DestinationRepository {
  const db = createClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey, { auth: { persistSession: false } });
  let cached: { at: number; places: Promise<Place[]> } | null = null;
  const load = () => {
    if (!cached || Date.now() - cached.at > 5 * 60_000) {
      const places = (async () => {
        const { data, error } = await db.from("place_catalog").select("place");
        if (error) throw new Error(`Supabase place_catalog: ${error.message}`);
        return (data ?? []).map((row) => row.place as Place);
      })();
      cached = { at: Date.now(), places };
      places.catch(() => (cached = null));
    }
    return cached.places;
  };
  return repositoryOver(load);
}

export const destinationRepository: DestinationRepository =
  process.env.DESTINATIONS_SOURCE === "supabase" && publicEnv.supabaseUrl ? supabaseRepository() : staticRepository;
