import type { CurrencyCode } from "@/types/domain";

export const TRAVEL_MODES = ["transit", "driving", "walking", "cycling"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export const BUDGET_CATEGORIES = ["transport", "accommodation", "food", "attractions", "activities", "misc"] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const PLANNING_MODES = ["standard", "ai"] as const;
export type PlanningMode = (typeof PLANNING_MODES)[number];

/**
 * Why the plan looks the way it does, generated from the itinerary data and validation results (not from
 * model prose), so it can never claim more than the checks support.
 */
export interface PlanRationale {
  destinations: string[];
  overnight: string;
  route: string;
  experiences: string[];
  tradeOffs: string[];
  /** What ATLAS could not verify (estimated journeys, unknown hours, bookings). */
  unverified: string[];
  /** Warnings that need the traveller's attention. */
  attention: string[];
  /** Checked against recorded data (opening hours for the dates, timetabled journeys). */
  verified?: string[];
  /** Timed-entry or ticketed places to book ahead. */
  requiresBooking?: string[];
  /** Constraints taken from the traveller's own instructions. */
  userProvided?: string[];
  /** What ATLAS changed in the AI's proposal, and why. */
  changes?: string[];
}

export interface AiPlanMeta {
  summary?: string;
  routeRationale?: string;
  tradeOffs?: string[];
  sources?: SourceRef[];
  engine?: string;
  model?: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd?: number;
  };
  rationale?: PlanRationale;
  /** Other-model rating recorded when the AI plan was generated. */
  rating?: {
    score?: number;
    reason?: string;
    weakPart?: "route" | "days";
    engine?: string;
    model?: string;
    attempts: number;
    skipped: boolean;
    missing?: string[];
    feedback?: string;
    log?: {
      attempt: number;
      checklistScore: number;
      checklistStatus: string;
      ratingScore?: number;
      ratingSkipped: boolean;
      reason?: string;
      missing: string[];
      feedback?: string;
      weakPart?: "route" | "days";
      retry?: "route" | "days";
      kept: boolean;
    }[];
  };
}

export const VALIDATION_STATUSES = ["ready", "ready-with-warnings", "needs-attention", "incomplete"] as const;
export const ISSUE_SEVERITIES = ["critical", "high", "medium", "low"] as const;

/** Deterministic validation recorded when a plan is generated (both planning modes). */
export interface TripValidation {
  status: (typeof VALIDATION_STATUSES)[number];
  score: number;
  issues: { severity: (typeof ISSUE_SEVERITIES)[number]; code: string; message: string; dayIndex?: number; slug?: string }[];
  /** Weakest transport basis used: timetable, live route estimate, or ATLAS estimate. */
  transport: "timetable" | "provider" | "cached" | "estimate" | "mixed";
  checkedAt: string;
}

/** A booking the traveller holds. `confirmed` reservations are never dropped by regeneration. */
export interface Reservation {
  /** Booking reference, as entered by the traveller. */
  ref?: string;
  /** Reserved time (HH:MM); the visit is scheduled at this time. */
  time?: string;
  confirmed: boolean;
  note?: string;
}

export interface SourceRef {
  url: string;
  title?: string;
  /** ISO date the information was retrieved. */
  retrievedAt?: string;
}

/**
 * A meal suggestion. `area` picks come from ATLAS research briefs (sourced dining areas);
 * `venue` picks are restaurants the traveller entered. ATLAS never invents venue names, ratings or prices.
 */
export interface RestaurantPick {
  id: string;
  kind: "venue" | "area";
  name: string;
  cuisine?: string;
  priceRange?: "$" | "$$" | "$$$" | "$$$$";
  /** Only set from a cited source. */
  rating?: { value: number; source: SourceRef };
  location?: string;
  note?: string;
  source?: SourceRef;
  provenance: "user" | "research";
}

export const DAY_ITEM_KINDS = ["meal", "free", "activity"] as const;
export type DayItemKind = (typeof DAY_ITEM_KINDS)[number];
export type MealKind = "lunch" | "dinner";

/**
 * Non-place entries of a day: meals, free time and custom activities. Every stored item was created or
 * edited by the traveller; untouched meal suggestions are computed by the timeline and not stored.
 */
export interface DayItem {
  id: string;
  kind: DayItemKind;
  meal?: MealKind;
  title?: string;
  /** HH:MM. Unset lets the timeline place the item. */
  time?: string;
  durationMin?: number;
  note?: string;
  skipped?: boolean;
  completed?: boolean;
  restaurants?: RestaurantPick[];
}

export interface TripStop {
  id: string;
  placeSlug: string;
  /** Personal note written by the traveller. */
  note?: string;
  /** AI-generated suggestion. Regenerating a day may replace this. */
  aiNote?: string;
  /** Explicit traveller instruction. Preserved when a day is regenerated. */
  instructions?: string;
  activities?: string[];
  /** Start time (HH:MM) set by the traveller. Unset means the timeline schedules it. */
  startTime?: string;
  /** Visit length set by the traveller. Unset means catalogue guidance (or a labelled default). */
  durationMin?: number;
  completed?: boolean;
  reservation?: Reservation;
  /** Added by the traveller (directly or by accepting a suggestion), so regeneration keeps it. */
  userAdded?: boolean;
}

export interface TripDay {
  id: string;
  /** Personal note written by the traveller. */
  note?: string;
  summary?: string;
  aiNote?: string;
  instructions?: string;
  diningNote?: string;
  stops: TripStop[];
  /** Meals, free time and custom activities the traveller added or edited. */
  items?: DayItem[];
  /** Where the night after this day is spent (a town-level place slug). Unset means ATLAS suggests one. */
  stay?: string;
}

export interface Expense {
  id: string;
  category: BudgetCategory;
  label: string;
  amount: number;
  currency: CurrencyCode;
  /** User-entered amounts are recorded as given; `paid` marks actual spend. */
  paid: boolean;
  date?: string;
}

export type BudgetTier = "budget" | "comfortable" | "premium";

/** Per-trip budget choices. Unset fields fall back to the trip itself (rooms, travel mode) or the comfortable tier. */
export interface TripBudgetPrefs {
  tier?: BudgetTier;
  /** Hotel tier when it differs from the overall budget tier. */
  hotelTier?: BudgetTier;
  foodTier?: BudgetTier;
  transportTier?: BudgetTier;
  /** Stop ids the traveller marked optional. They are priced separately and left out of the mandatory total. */
  optionalStopIds?: string[];
  /** User-chosen contingency, as a percent of the known-plus-estimated mandatory total. Unset means no contingency is added. */
  contingencyPercent?: number;
  /** Hotel breakfast is included. Recorded, but the daily food figure is not reduced without a published breakfast price. */
  breakfastIncluded?: boolean;
  /** Traveller-entered nightly room prices, keyed by night index. These replace reference and live quotes. */
  hotelNightly?: Record<string, { amount: number; currency: CurrencyCode; hotelName?: string }>;
}

export interface Trip {
  id: string;
  name: string;
  /** ISO date (YYYY-MM-DD) of day 1, or null when undated. */
  startDate: string | null;
  travelers: number;
  /** Hotel rooms to book each night; unset means one room per two travellers. */
  rooms?: number;
  budget?: TripBudgetPrefs;
  defaultMode: TravelMode;
  /** Per-leg overrides keyed by `legKey(from, to)`. */
  legModes: Record<string, TravelMode>;
  /** Where the traveller arrives; shown as an untimed arrival transfer when Day 1 starts in a different town. */
  arrivalSlug?: string;
  /** Where the traveller leaves from; the last day ends with the journey there. Unset means no departure leg. */
  departureSlug?: string;
  days: TripDay[];
  expenses: Expense[];
  notes?: string;
  /** Traveller instructions for the whole trip, e.g. "Nothing before 10 AM". The planner and assistant follow them. */
  instructions?: string;
  preferences?: {
    interests: string[];
    exclusions: string[];
    preferences: string[];
    firstVisit?: boolean;
    party?: "solo" | "couple" | "family" | "friends";
  };
  /** How this trip was initially generated. Absent on older trips (treated as standard). */
  planningMode?: PlanningMode;
  /** Rationale, trade-offs, research provenance and usage recorded by AI-Powered Planning. */
  aiPlan?: AiPlanMeta;
  /** Validation status when the plan was generated; stale once the traveller edits the trip. */
  validation?: TripValidation;
  createdAt: string;
  updatedAt: string;
}

/**
 * `stop`: between two stops. `from-stay`: the morning leg from the night's stay to the day's first stop.
 * `to-stay`: the evening leg from the day's last stop to where the night is spent.
 */
export type LegKind = "stop" | "from-stay" | "to-stay" | "from-arrival" | "to-departure";

export interface TripLeg {
  key: string;
  kind: LegKind;
  fromSlug: string;
  toSlug: string;
  /** Index of the day on which the leg is travelled. */
  dayIndex: number;
  /** The stop this leg arrives at; unset for evening legs to the stay. */
  toStopId?: string;
  mode: TravelMode;
  date: string | null;
}

export interface NightStay {
  slug: string;
  /** Picked by the traveller, rather than suggested by ATLAS. */
  chosen: boolean;
}
