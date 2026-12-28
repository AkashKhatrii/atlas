import { z } from "zod";
import { CURRENCIES } from "@/types/domain";
import { BUDGET_CATEGORIES, DAY_ITEM_KINDS, ISSUE_SEVERITIES, PLANNING_MODES, TRAVEL_MODES, VALIDATION_STATUSES } from "@/features/itineraries/types";

const slug = z.string().regex(/^[a-z0-9-]{1,80}$/);
const id = z.string().min(1).max(80);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const minutes = z.number().int().min(5).max(16 * 60);

export const travelModeSchema = z.enum(TRAVEL_MODES);

const sourceRefSchema = z.object({
  url: z.url().max(600),
  title: z.string().max(200).optional(),
  retrievedAt: z.string().max(40).optional(),
});

export const reservationSchema = z.object({
  ref: z.string().max(120).optional(),
  time: clock.optional(),
  confirmed: z.boolean(),
  note: z.string().max(500).optional(),
});

export const restaurantPickSchema = z.object({
  id,
  kind: z.enum(["venue", "area"]),
  name: z.string().min(1).max(160),
  cuisine: z.string().max(80).optional(),
  priceRange: z.enum(["$", "$$", "$$$", "$$$$"]).optional(),
  rating: z.object({ value: z.number().min(0).max(5), source: sourceRefSchema }).optional(),
  location: z.string().max(200).optional(),
  note: z.string().max(500).optional(),
  source: sourceRefSchema.optional(),
  provenance: z.enum(["user", "research"]),
});

export const dayItemSchema = z.object({
  id,
  kind: z.enum(DAY_ITEM_KINDS),
  meal: z.enum(["lunch", "dinner"]).optional(),
  title: z.string().max(160).optional(),
  time: clock.optional(),
  durationMin: minutes.optional(),
  note: z.string().max(1000).optional(),
  skipped: z.boolean().optional(),
  completed: z.boolean().optional(),
  restaurants: z.array(restaurantPickSchema).max(6).optional(),
});

export const tripStopSchema = z.object({
  id,
  placeSlug: slug,
  note: z.string().max(2000).optional(),
  aiNote: z.string().max(2000).optional(),
  instructions: z.string().max(2000).optional(),
  activities: z.array(z.string().max(240)).max(12).optional(),
  startTime: clock.optional(),
  durationMin: minutes.optional(),
  completed: z.boolean().optional(),
  reservation: reservationSchema.optional(),
  userAdded: z.boolean().optional(),
});

export const tripDaySchema = z.object({
  id,
  note: z.string().max(2000).optional(),
  summary: z.string().max(500).optional(),
  aiNote: z.string().max(2000).optional(),
  instructions: z.string().max(2000).optional(),
  diningNote: z.string().max(1000).optional(),
  stops: z.array(tripStopSchema).max(30),
  items: z.array(dayItemSchema).max(20).optional(),
  stay: slug.optional(),
});

export const expenseSchema = z.object({
  id,
  category: z.enum(BUDGET_CATEGORIES),
  label: z.string().min(1).max(200),
  amount: z.number().nonnegative().max(1_000_000),
  currency: z.enum(CURRENCIES),
  paid: z.boolean(),
  date: isoDate.optional(),
});

export const tripSchema = z.object({
  id,
  name: z.string().min(1).max(120),
  // The database strips nulls when it returns a trip, so an undated trip comes back without the key.
  startDate: isoDate.nullable().default(null),
  travelers: z.number().int().min(1).max(50),
  rooms: z.number().int().min(1).max(50).optional(),
  budget: z
    .object({
      tier: z.enum(["budget", "comfortable", "premium"]).optional(),
      hotelTier: z.enum(["budget", "comfortable", "premium"]).optional(),
      foodTier: z.enum(["budget", "comfortable", "premium"]).optional(),
      transportTier: z.enum(["budget", "comfortable", "premium"]).optional(),
      optionalStopIds: z.array(z.string().max(80)).max(200).optional(),
      contingencyPercent: z.number().min(0).max(50).optional(),
      breakfastIncluded: z.boolean().optional(),
      hotelNightly: z
        .record(
          z.string().regex(/^\d+$/),
          z.object({
            amount: z.number().positive().max(1_000_000),
            currency: z.enum(CURRENCIES),
            hotelName: z.string().max(120).optional(),
          }),
        )
        .optional(),
    })
    .optional(),
  defaultMode: travelModeSchema,
  legModes: z.record(z.string().max(170), travelModeSchema),
  arrivalSlug: z.string().max(80).optional(),
  departureSlug: z.string().max(80).optional(),
  days: z.array(tripDaySchema).min(1).max(60),
  expenses: z.array(expenseSchema).max(500),
  notes: z.string().max(5000).optional(),
  instructions: z.string().max(2000).optional(),
  preferences: z
    .object({
      interests: z.array(z.string().max(40)).max(20),
      exclusions: z.array(z.string().max(80)).max(20),
      preferences: z.array(z.string().max(120)).max(20),
      firstVisit: z.boolean().optional(),
      party: z.enum(["solo", "couple", "family", "friends"]).optional(),
    })
    .optional(),
  planningMode: z.enum(PLANNING_MODES).optional(),
  aiPlan: z
    .object({
      summary: z.string().max(2000).optional(),
      routeRationale: z.string().max(2000).optional(),
      tradeOffs: z.array(z.string().max(400)).max(10).optional(),
      sources: z.array(sourceRefSchema).max(20).optional(),
      engine: z.string().max(40).optional(),
      model: z.string().max(80).optional(),
      usage: z
        .object({
          inputTokens: z.number().int().nonnegative(),
          outputTokens: z.number().int().nonnegative(),
          estimatedCostUsd: z.number().nonnegative().optional(),
        })
        .optional(),
      rationale: z
        .object({
          destinations: z.array(z.string().max(400)).max(12),
          overnight: z.string().max(800),
          route: z.string().max(1200),
          experiences: z.array(z.string().max(300)).max(16),
          tradeOffs: z.array(z.string().max(400)).max(10),
          unverified: z.array(z.string().max(400)).max(12),
          attention: z.array(z.string().max(400)).max(12),
          verified: z.array(z.string().max(400)).max(12).optional(),
          requiresBooking: z.array(z.string().max(400)).max(16).optional(),
          userProvided: z.array(z.string().max(400)).max(12).optional(),
          changes: z.array(z.string().max(400)).max(24).optional(),
        })
        .optional(),
      rating: z
        .object({
          score: z.number().min(0).max(100).optional(),
          reason: z.string().max(1200).optional(),
          weakPart: z.enum(["route", "days"]).optional(),
          engine: z.string().max(40).optional(),
          model: z.string().max(80).optional(),
          attempts: z.number().int().min(1).max(5),
          skipped: z.boolean(),
          missing: z.array(z.string().max(240)).max(8).optional(),
          feedback: z.string().max(1200).optional(),
          log: z
            .array(
              z.object({
                attempt: z.number().int().min(1).max(5),
                checklistScore: z.number().min(0).max(100),
                checklistStatus: z.string().max(40),
                ratingScore: z.number().min(0).max(100).optional(),
                ratingSkipped: z.boolean(),
                reason: z.string().max(1200).optional(),
                missing: z.array(z.string().max(240)).max(8),
                feedback: z.string().max(1200).optional(),
                weakPart: z.enum(["route", "days"]).optional(),
                retry: z.enum(["route", "days"]).optional(),
                kept: z.boolean(),
              }),
            )
            .max(5)
            .optional(),
        })
        .optional(),
    })
    .optional(),
  validation: z
    .object({
      status: z.enum(VALIDATION_STATUSES),
      score: z.number().min(0).max(100),
      issues: z
        .array(
          z.object({
            severity: z.enum(ISSUE_SEVERITIES),
            code: z.string().max(40),
            message: z.string().max(300),
            dayIndex: z.number().int().nonnegative().optional(),
            slug: z.string().max(120).optional(),
          }),
        )
        .max(25),
      transport: z.enum(["timetable", "provider", "cached", "estimate", "mixed"]),
      checkedAt: z.string().max(40),
    })
    .optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** Cloud trips are stored under UUID primary keys. */
export const cloudTripSchema = tripSchema.extend({
  id: z.uuid(),
  days: z
    .array(tripDaySchema.extend({ id: z.uuid(), stops: z.array(tripStopSchema.extend({ id: z.uuid() })).max(30) }))
    .min(1)
    .max(60),
  expenses: z.array(expenseSchema.extend({ id: z.uuid() })).max(500),
});
