export type SourceKind = "official-tourism" | "official-attraction" | "publication" | "blog" | "community" | "catalogue";

export interface ResearchSource {
  url: string;
  title: string;
  kind: SourceKind;
  retrievedAt: string;
  confidence: "high" | "medium" | "low";
}

export interface ResearchFinding {
  claim: string;
  kind: "popularity" | "editorial" | "practical" | "seasonal" | "value" | "dining" | "itinerary";
  slugs?: string[];
  sources: ResearchSource[];
}

export interface DestinationBrief {
  countryCode: string;
  destinationSlug?: string;
  retrievedAt: string;
  firstVisitClusters: string[];
  recommendedSlugs: string[];
  optionalSlugs: string[];
  skipUnlessInterested: string[];
  commonlyCombined: string[][];
  /** `nearSlugs`: catalogue places the area is a sensible meal stop for. */
  diningAreas: { name: string; note: string; sources: ResearchSource[]; nearSlugs?: string[] }[];
  findings: ResearchFinding[];
  sources: ResearchSource[];
}
