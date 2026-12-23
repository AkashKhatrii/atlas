import { RESEARCH_BRIEFS } from "./briefs";
import type { DestinationBrief, ResearchFinding } from "./types";

export type { DestinationBrief, ResearchFinding, ResearchSource } from "./types";
export { RESEARCH_BRIEFS } from "./briefs";

const briefCache = new Map<string, DestinationBrief[]>();

export function briefsFor(countryCodes: string[], destinationSlug?: string): DestinationBrief[] {
  const key = `${countryCodes.slice().sort().join(",")}|${destinationSlug ?? ""}`;
  const cached = briefCache.get(key);
  if (cached) return cached;
  const briefs = RESEARCH_BRIEFS.filter(
    (brief) => countryCodes.includes(brief.countryCode) && (!destinationSlug || !brief.destinationSlug || brief.destinationSlug === destinationSlug),
  );
  briefCache.set(key, briefs);
  return briefs;
}

export function researchBoost(slug: string, countryCodes: string[], firstVisit?: boolean): number {
  const briefs = briefsFor(countryCodes);
  let score = 0;
  for (const brief of briefs) {
    if (brief.recommendedSlugs.includes(slug)) score += firstVisit === false ? 6 : 12;
    if (brief.optionalSlugs.includes(slug)) score += 3;
    if (brief.skipUnlessInterested.includes(slug)) score -= 10;
  }
  return score;
}

export function researchFindingsFor(slug: string, countryCodes: string[]): ResearchFinding[] {
  return briefsFor(countryCodes).flatMap((brief) => brief.findings.filter((finding) => finding.slugs?.includes(slug)));
}

export function diningSuggestions(countryCodes: string[]): DestinationBrief["diningAreas"] {
  return briefsFor(countryCodes).flatMap((brief) => brief.diningAreas);
}

/**
 * Researched dining areas that make sense for a day: areas recorded as near one of the day's places first,
 * then (when the day is in the brief's own destination) the destination's other areas. Never areas from
 * another city.
 */
export function diningAreasNear(countryCodes: string[], nearSlugs: readonly string[]): DestinationBrief["diningAreas"] {
  const near = new Set(nearSlugs);
  const briefs = briefsFor(countryCodes);
  const matched = briefs.flatMap((b) => b.diningAreas.filter((a) => a.nearSlugs?.some((s) => near.has(s))));
  const inDestination = briefs.filter((b) => b.destinationSlug && near.has(b.destinationSlug)).flatMap((b) => b.diningAreas);
  const unplaced = briefs.filter((b) => !b.destinationSlug).flatMap((b) => b.diningAreas.filter((a) => !a.nearSlugs));
  return [...new Set([...matched, ...inDestination, ...unplaced])];
}

export function researchBriefPayload(countryCodes: string[], query?: string) {
  const briefs = briefsFor(countryCodes);
  const needle = query?.trim().toLowerCase();
  return briefs.map((brief) => ({
    country: brief.countryCode,
    destination: brief.destinationSlug ?? null,
    retrieved_at: brief.retrievedAt,
    first_visit_clusters: brief.firstVisitClusters,
    recommended_slugs: brief.recommendedSlugs,
    optional_slugs: brief.optionalSlugs,
    skip_unless_interested: brief.skipUnlessInterested,
    commonly_combined: brief.commonlyCombined,
    dining_areas: brief.diningAreas,
    findings: needle
      ? brief.findings.filter((finding) => finding.claim.toLowerCase().includes(needle) || finding.slugs?.some((slug) => slug.includes(needle)))
      : brief.findings,
    sources: brief.sources,
    note: "Research findings influence ranking. They are not automatic itinerary stops. Official pages are the source for prices, hours and closures. Traveller discussion is qualitative only.",
  }));
}
