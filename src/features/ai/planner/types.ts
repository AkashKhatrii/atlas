import type { AiPlanMeta, SourceRef, Trip } from "@/features/itineraries/types";
import type { InterpretedRequest, QualityReport, TripRequest } from "@/features/planning/types";
import type { LlmUsage } from "../llm";

export type AiStage = "intent" | "research" | "route" | "days" | "validate" | "review";

export const AI_STAGE_LABELS: Record<AiStage, string> = {
  intent: "Understanding your travel preferences",
  research: "Researching destinations and experiences",
  route: "Designing your route and overnight stays",
  days: "Building your daily itinerary",
  validate: "Checking travel times and opening hours",
  review: "Reviewing and refining your trip",
};

export interface AiProgressEvent {
  stage: AiStage;
  status: "running" | "done";
  label: string;
  detail?: string;
}

export interface AiPlanInput extends TripRequest {
  instructions?: string;
}

export interface TripProfile {
  request: InterpretedRequest;
  instructions: string;
  /** Natural-language preferences distilled from free-text instructions. */
  extractedPreferences: string[];
  /** Slugs or keywords explicitly excluded by the traveller (e.g. "gornergrat", "religious"). */
  explicitExclusions: string[];
  /** Key traveller goals in plain language. */
  summary: string;
}

export interface CatalogueCandidate {
  slug: string;
  name: string;
  kind: string;
  category: string;
  countryCode: string;
  region: string;
  parentSlug?: string;
  cluster?: string;
  durationHours: string;
  bestTime?: string;
  religious?: boolean;
  walkingIntensity?: string;
  openingHours?: string;
  weeklyClosures?: string[];
  priority?: number;
  summary: string;
}

export interface ResearchDossier {
  candidates: CatalogueCandidate[];
  briefs: {
    countryCode: string;
    recommendedSlugs: string[];
    optionalSlugs: string[];
    skipUnlessInterested: string[];
    commonlyCombined: string[][];
    diningAreas: { name: string; note: string }[];
    findings: { claim: string; kind: string }[];
  }[];
  liveExcerpts: { url: string; excerpt: string; retrievedAt: string }[];
  sources: SourceRef[];
  cached: boolean;
}

export interface ProposedBase {
  baseSlug: string;
  nights: number;
  regionName: string;
  why: string;
}

export interface ProposedRoute {
  bases: ProposedBase[];
  excluded: { slugOrName: string; reason: string }[];
  routeRationale: string;
  challenges: string[];
}

export interface ProposedDayStop {
  slug: string;
  why: string;
  tip?: string;
}

export interface ProposedDay {
  dayIndex: number;
  baseSlug: string;
  staySlug: string | null;
  summary: string;
  diningNote?: string;
  stops: ProposedDayStop[];
}

export interface ValidationIssue {
  severity: "critical" | "warning";
  dayIndex?: number;
  slug?: string;
  code: "unknown-slug" | "closed-day" | "outside-hours" | "excluded" | "empty-day" | "heavy-travel" | "rushed-day" | "duplicate-stop" | "wrong-day-count";
  message: string;
}

export interface AiPlanResult {
  trip: Trip;
  warnings: string[];
  assumptions: string[];
  quality: QualityReport;
  aiPlan: AiPlanMeta;
  usage: LlmUsage;
}
