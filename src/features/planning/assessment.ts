/**
 * Shared vocabulary for itinerary validation in both planning modes.
 *
 * Severities:
 * - critical: impossible schedules, closed attractions, invalid transport assumptions, excluded places;
 * - high: excessive travel, infeasible transfers, duplicate experiences;
 * - medium: poor sequencing, overpacked days, weak balance;
 * - low: optional improvements and minor inefficiencies.
 */
import { ISSUE_SEVERITIES, VALIDATION_STATUSES, type TripValidation } from "@/features/itineraries/types";

export { ISSUE_SEVERITIES, VALIDATION_STATUSES };
export type IssueSeverity = (typeof ISSUE_SEVERITIES)[number];

export type IssueCode =
  | "unknown-slug"
  | "closed-day"
  | "outside-hours"
  | "excluded"
  | "empty-day"
  | "empty-plan"
  | "no-catalogue"
  | "wrong-day-count"
  | "implausible-transport"
  | "overloaded-transfer-day"
  | "heavy-travel"
  | "excursion-on-transfer-day"
  | "departure-day-excursion"
  | "arrival-day-excursion"
  | "overloaded-day"
  | "transport-burden"
  | "route-order"
  | "stranded-excursion"
  | "late-finish"
  | "duplicate-stop"
  | "repeated-attraction"
  | "same-attraction"
  | "nested-double-count"
  | "rushed-day"
  | "thin-day"
  | "backtracking"
  | "season"
  | "far-departure"
  | "combined-split"
  | "hours-unknown"
  | "skipped-country"
  | "removed-stop";

export interface PlanIssue {
  severity: IssueSeverity;
  code: IssueCode;
  message: string;
  dayIndex?: number;
  slug?: string;
}

export type ValidationStatus = (typeof VALIDATION_STATUSES)[number];

export const VALIDATION_STATUS_LABEL: Record<ValidationStatus, string> = {
  ready: "Ready",
  "ready-with-warnings": "Ready with warnings",
  "needs-attention": "Needs attention",
  incomplete: "Incomplete information",
};

const PENALTY: Record<IssueSeverity, number> = { critical: 20, high: 8, medium: 3, low: 1 };
/** The best score a plan can have while an issue of this severity is open. */
const CAP: Record<IssueSeverity, number> = { critical: 59, high: 84, medium: 94, low: 100 };

/** Applies severity penalties and caps, so a plan with a critical problem can never score as ready. */
export function scoreWithIssues(baseScore: number, issues: readonly PlanIssue[]): number {
  let score = baseScore;
  let cap = 100;
  for (const issue of issues) {
    score -= PENALTY[issue.severity];
    cap = Math.min(cap, CAP[issue.severity]);
  }
  return Math.max(0, Math.min(100, Math.round(Math.min(score, cap))));
}

export interface InformationGaps {
  /** Stops whose opening hours are unknown. */
  unknownHours: number;
  stops: number;
  /** Trip has no start date, so weekly closures can't be checked. */
  undated: boolean;
}

/**
 * Critical or high issues need the traveller's attention. Otherwise, when too much is unknown to check
 * (no dates, or most opening hours unrecorded), the plan is incomplete rather than ready.
 */
export function validationStatus(issues: readonly PlanIssue[], gaps?: InformationGaps): ValidationStatus {
  if (issues.some((i) => i.severity === "critical" || i.severity === "high")) return "needs-attention";
  if (gaps && (gaps.undated || (gaps.stops > 0 && gaps.unknownHours / gaps.stops > 0.5))) return "incomplete";
  if (issues.some((i) => i.severity === "medium")) return "ready-with-warnings";
  return "ready";
}

export function sortIssues<T extends PlanIssue>(issues: readonly T[]): T[] {
  const rank = (s: IssueSeverity) => ISSUE_SEVERITIES.indexOf(s);
  return [...issues].sort((a, b) => rank(a.severity) - rank(b.severity) || (a.dayIndex ?? -1) - (b.dayIndex ?? -1));
}

/** The compact record stored on a trip. */
export function toTripValidation(quality: { score: number; status: ValidationStatus; issues: PlanIssue[]; transportConfidence: TripValidation["transport"] }): TripValidation {
  return {
    status: quality.status,
    score: quality.score,
    issues: sortIssues(quality.issues).slice(0, 25).map(({ severity, code, message, dayIndex, slug }) => ({ severity, code, message: message.slice(0, 300), dayIndex, slug })),
    transport: quality.transportConfidence,
    checkedAt: new Date().toISOString(),
  };
}

/** De-duplicates by code, day and place, keeping the most severe. */
export function dedupeIssues(issues: readonly PlanIssue[]): PlanIssue[] {
  const seen = new Map<string, PlanIssue>();
  for (const issue of sortIssues(issues)) {
    const key = `${issue.code}|${issue.dayIndex ?? ""}|${issue.slug ?? issue.message}`;
    if (!seen.has(key)) seen.set(key, issue);
  }
  return [...seen.values()];
}
