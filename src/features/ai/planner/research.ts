import "server-only";
import { visitHours } from "@/features/planning/metadata";
import { cachedResearchLocation } from "@/features/research/cache";
import { airportFor } from "@/features/transport/airports";
import type { SourceRef } from "@/features/itineraries/types";
import { weeklyClosures } from "@/lib/opening-hours";
import type { Place } from "@/types/domain";
import type { CatalogueCandidate, ResearchDossier, TripProfile } from "./types";

const MAX_CANDIDATES = 65;

function isExplicitlyExcluded(place: Place, profile: TripProfile): boolean {
  const exclusions = profile.explicitExclusions.map((e) => e.toLowerCase());
  if (exclusions.includes("religious") && place.religious) return true;
  if (exclusions.includes("museum") && place.category === "museum") return true;
  if (exclusions.includes("theme-park") && place.themePark) return true;
  const slug = place.slug.toLowerCase();
  const name = place.name.toLowerCase();
  return exclusions.some((ex) => ex.length >= 4 && (slug.includes(ex) || name.includes(ex)));
}

/**
 * Stage 2: Research destinations & experiences.
 * Retrieves only relevant catalogue candidates (never the whole catalogue),
 * cached destination briefs, and live official snippets with provenance.
 */
export async function researchTrip(profile: TripProfile, allPlaces: Place[]): Promise<ResearchDossier> {
  const countries = new Set(profile.request.countries.map((c) => c.toUpperCase()));
  const interests = new Set<string>(profile.request.interests);

  const inCountries = allPlaces.filter((p) => countries.has(p.countryCode.toUpperCase()) && !isExplicitlyExcluded(p, profile));

  // Rank candidates so the model receives the most relevant destinations & sights, capped at MAX_CANDIDATES.
  const ranked = [...inCountries].sort((a, b) => {
    const destDiff = Number(b.kind === "destination") - Number(a.kind === "destination");
    const prioA = a.editorialPriority ?? 3;
    const prioB = b.editorialPriority ?? 3;
    const intA = interests.has(a.category) ? 1 : 0;
    const intB = interests.has(b.category) ? 1 : 0;
    return prioA - prioB || intB - intA || destDiff || (b.popularity ?? 0) - (a.popularity ?? 0);
  });

  const selected = ranked.slice(0, MAX_CANDIDATES);
  const candidates: CatalogueCandidate[] = selected.map((p) => {
    const closures = weeklyClosures(p.openingHours);
    const airport = p.kind === "destination" ? airportFor(p) : null;
    return {
      slug: p.slug,
      name: p.name,
      kind: p.kind,
      category: p.category,
      countryCode: p.countryCode,
      region: p.region,
      parentSlug: p.parentSlug,
      cluster: p.cluster,
      durationHours: `${visitHours(p)}h`,
      bestTime: p.bestTime,
      religious: p.religious || undefined,
      walkingIntensity: p.walkingIntensity,
      openingHours: p.openingHours?.label,
      weeklyClosures: closures.length && closures.length < 7 ? closures : undefined,
      priority: p.editorialPriority,
      airport: p.kind === "destination" ? (airport ? `${airport.airport.iata} ${airport.airport.name}, ${Math.round(airport.km)} km` : "none within reach") : undefined,
      overnight: p.overnightExperience || undefined,
      summary: p.summary.slice(0, 140),
    };
  });

  const researched = await cachedResearchLocation({
    countries: [...countries],
    query: profile.instructions || undefined,
    fetchOfficial: true,
  });

  const sources: SourceRef[] = [];
  const seenUrls = new Set<string>();
  for (const brief of researched.briefs) {
    for (const src of brief.sources) {
      if (seenUrls.has(src.url)) continue;
      seenUrls.add(src.url);
      sources.push({ url: src.url, title: src.title, retrievedAt: src.retrievedAt });
    }
  }

  const liveExcerpts = researched.live_official_pages
    .filter((p): p is { url: string; retrievedAt: string; excerpt: string } => Boolean(p.excerpt))
    .map((p) => ({ url: p.url, excerpt: p.excerpt.slice(0, 500), retrievedAt: p.retrievedAt }));

  return {
    candidates,
    briefs: researched.briefs.map((b) => ({
      countryCode: b.country,
      recommendedSlugs: b.recommended_slugs,
      optionalSlugs: b.optional_slugs,
      skipUnlessInterested: b.skip_unless_interested,
      commonlyCombined: b.commonly_combined,
      diningAreas: b.dining_areas.map((d) => ({ name: d.name, note: d.note })),
      findings: b.findings.slice(0, 8).map((f) => ({ claim: f.claim, kind: f.kind })),
    })),
    liveExcerpts,
    sources: sources.slice(0, 12),
    cached: researched.cached,
  };
}
