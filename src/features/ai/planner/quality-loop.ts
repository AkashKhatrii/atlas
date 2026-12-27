import type { PlanIssue } from "@/features/planning/assessment";

/** Other-model rating a trip must reach, together with a clear checklist, before Plan with AI keeps it. */
export const RATING_THRESHOLD = 75;
/** First plan plus 4 extra attempts. */
export const MAX_PLAN_ATTEMPTS = 5;

const ROUTE_ISSUE_CODES = new Set(["transport-burden", "route-order", "stranded-excursion"]);

export type WeakPart = "route" | "days";

export interface TripRating {
  score: number;
  reason: string;
  /** What the trip still lacks relative to the request. */
  missing?: string[];
  /** Concrete instructions for the next planning attempt. */
  feedback?: string;
  weakPart: WeakPart;
}

export interface AttemptLogEntry {
  attempt: number;
  checklistScore: number;
  checklistStatus: string;
  ratingScore?: number;
  ratingSkipped: boolean;
  reason?: string;
  missing: string[];
  feedback?: string;
  weakPart?: WeakPart;
  /** Set when this attempt missed the bar and ATLAS retried. */
  retry?: WeakPart;
  kept: boolean;
}

export interface RatedAttempt {
  cleared: boolean;
  checklistScore: number;
  /** Null when the other model did not rate this attempt. */
  ratingScore: number | null;
}

type IssueLike = Pick<PlanIssue, "severity"> & { code: string };

export function checklistClear(issues: readonly IssueLike[]): boolean {
  return !issues.some((issue) => issue.severity === "critical" || issue.severity === "high");
}

/** A skipped rating leaves the checklist as the only bar for that attempt. */
export function attemptClears(issues: readonly IssueLike[], rating: TripRating | null): boolean {
  if (!checklistClear(issues)) return false;
  return rating === null || rating.score >= RATING_THRESHOLD;
}

export function retryTarget(issues: readonly IssueLike[], rating: TripRating | null): WeakPart {
  const routeIssue = issues.some(
    (issue) => (issue.severity === "critical" || issue.severity === "high") && ROUTE_ISSUE_CODES.has(issue.code),
  );
  if (routeIssue || rating?.weakPart === "route") return "route";
  return "days";
}

/** True when `candidate` ranks above `current`. Ties keep the earlier trip. */
export function betterAttempt(current: RatedAttempt, candidate: RatedAttempt): boolean {
  if (candidate.cleared !== current.cleared) return candidate.cleared;
  if (candidate.ratingScore !== null && current.ratingScore !== null && candidate.ratingScore !== current.ratingScore) {
    return candidate.ratingScore > current.ratingScore;
  }
  return candidate.checklistScore > current.checklistScore;
}
