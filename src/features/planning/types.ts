import type { Category, Exclusion, ExperienceType, Place } from "@/types/domain";
import type { TravelMode } from "@/features/itineraries/types";
import type { Pace } from "@/features/itineraries/draft";
import type { Journey } from "@/features/transport/types";
import type { PlanIssue, ValidationStatus } from "./assessment";

export const WALKING_TOLERANCES = ["low", "moderate", "high"] as const;
export type WalkingTolerance = (typeof WALKING_TOLERANCES)[number];

export const STAY_STYLES = ["one-base", "few-bases", "flexible"] as const;
export type StayStyle = (typeof STAY_STYLES)[number];

export const BUDGET_LEVELS = ["budget", "moderate", "comfortable", "luxury"] as const;
export type BudgetLevel = (typeof BUDGET_LEVELS)[number];

export interface TripRequest {
  countries: string[];
  days: number;
  startDate: string | null;
  travelers: number;
  mode: TravelMode;
  pace: Pace;
  interests: Category[];
  exclusions?: Exclusion[];
  preferences?: ExperienceType[];
  firstVisit?: boolean;
  party?: "solo" | "couple" | "family" | "friends";
  name?: string;
  originPlace?: string | null;
  arrivalPlace?: string | null;
  departurePlace?: string | null;
  arrivalTime?: string | null;
  departureTime?: string | null;
  visitAllCountries?: boolean;
  stayStyle?: StayStyle;
  walkingTolerance?: WalkingTolerance;
  maxTravelMin?: number | null;
  earlyStarts?: boolean;
  budget?: BudgetLevel | null;
}

export interface InterpretedRequest extends TripRequest {
  countries: string[];
  days: number;
  month: number | null;
  arrival: Place | null;
  departure: Place | null;
  arrivalHour: number | null;
  departureHour: number | null;
  stayStyle: StayStyle;
  walkingTolerance: WalkingTolerance;
  visitAllCountries: boolean;
  assumptions: string[];
}

export interface TravelEstimate {
  fromSlug: string;
  toSlug: string;
  mode: TravelMode;
  distanceKm: number;
  durationMin: number;
  transfers: number;
  verification: "estimate" | "provider" | "timetable" | "cached";
  provider: string;
  notes: string[];
  /** Door-to-door breakdown; `durationMin` equals `journey.totalMin` when present. */
  journey?: Journey;
}

export type TravelLookup = (from: Place, to: Place, mode: TravelMode) => TravelEstimate;

export interface RegionCluster {
  id: string;
  countryCode: string;
  name: string;
  places: Place[];
  bases: Place[];
  center: Place;
}

export interface SelectedRegion {
  cluster: RegionCluster;
  base: Place;
  days: number;
}

export interface DayPlan {
  dayIndex: number;
  regionName: string;
  base: Place;
  start: Place;
  stops: Place[];
  stay: Place | null;
  travelMin: number;
  visitHours: number;
  note: string;
}

export interface QualityReport {
  score: number;
  emptyDays: number;
  stayChanges: number;
  totalTravelMin: number;
  backtracking: number;
  seasonalWarnings: number;
  unverifiedTravel: boolean;
  interestCoverage: number;
  diversity: number;
  coherentExcursionDays: number;
  rushedDays: number;
  transportConfidence: "timetable" | "provider" | "cached" | "estimate" | "mixed";
  warnings: string[];
  /** Graded feasibility issues; `score` is capped by the most severe. */
  issues: PlanIssue[];
  status: ValidationStatus;
}

export interface CoverageDiagnostic {
  considered: { slug: string; significance: number; role: string }[];
  selected: string[];
  excluded: { slug: string; reason: string }[];
  categories: Record<string, number>;
  overlaps: string[];
  omittedMajor: { slug: string; reason: string }[];
}

export interface PlannedTrip {
  request: InterpretedRequest;
  regions: SelectedRegion[];
  days: DayPlan[];
  quality: QualityReport;
  warnings: string[];
  assumptions: string[];
  diagnostic?: CoverageDiagnostic;
}
