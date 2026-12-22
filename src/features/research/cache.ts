import "server-only";
import { researchLocation } from "./live";

const TTL_MS = 15 * 60_000;
const MAX_ENTRIES = 60;

type ResearchResult = Awaited<ReturnType<typeof researchLocation>>;
const cache = new Map<string, { value: ResearchResult; expires: number }>();

/**
 * Cached wrapper around `researchLocation` so repeated planning stages and
 * assistant queries don't re-fetch official destination pages.
 */
export async function cachedResearchLocation(args: {
  countries: string[];
  query?: string;
  fetchOfficial?: boolean;
}): Promise<ResearchResult & { cached: boolean }> {
  const key = `${[...args.countries].map((c) => c.toUpperCase()).sort().join(",")}|${(args.query ?? "").trim().toLowerCase()}|${args.fetchOfficial ? "1" : "0"}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) {
    return { ...hit.value, cached: true };
  }
  const value = await researchLocation(args);
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  cache.set(key, { value, expires: Date.now() + TTL_MS });
  return { ...value, cached: false };
}

export function clearResearchCache() {
  cache.clear();
}
