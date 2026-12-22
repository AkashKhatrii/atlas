import type { CurrencyCode } from "@/types/domain";

export const TRAVEL_MODES = ["transit", "driving", "walking", "cycling"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export const BUDGET_CATEGORIES = ["transport", "accommodation", "food", "attractions", "activities", "misc"] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const PLANNING_MODES = ["standard", "ai"] as const;
export type PlanningMode = (typeof PLANNING_MODES)[number];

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

export interface Trip {
  id: string;
  name: string;
  /** ISO date (YYYY-MM-DD) of day 1, or null when undated. */
  startDate: string | null;
  travelers: number;
  /** Hotel rooms to book each night; unset means one room per two travellers. */
  rooms?: number;
  defaultMode: TravelMode;
  /** Per-leg overrides keyed by `legKey(from, to)`. */
  legModes: Record<string, TravelMode>;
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
  createdAt: string;
  updatedAt: string;
}

/**
 * `stop`: between two stops. `from-stay`: the morning leg from the night's stay to the day's first stop.
 * `to-stay`: the evening leg from the day's last stop to where the night is spent.
 */
export type LegKind = "stop" | "from-stay" | "to-stay";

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
