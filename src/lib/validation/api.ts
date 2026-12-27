import { z } from "zod";
import { PACES } from "@/features/itineraries/draft";
import { PLANNING_MODES } from "@/features/itineraries/types";
import { CATEGORIES, CURRENCIES, EXCLUSIONS, EXPERIENCE_TYPES } from "@/types/domain";
import { tripSchema, travelModeSchema } from "./trip";

const csvCategories = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(",").filter(Boolean) : undefined))
  .pipe(z.array(z.enum(CATEGORIES)).optional());

export const destinationsQuerySchema = z.object({
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .optional(),
  categories: csvCategories,
});

export const searchQuerySchema = destinationsQuerySchema.extend({
  q: z.string().trim().max(100).default(""),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const routeRequestSchema = z.object({
  fromSlug: z.string().regex(/^[a-z0-9-]{1,80}$/),
  toSlug: z.string().regex(/^[a-z0-9-]{1,80}$/),
  mode: travelModeSchema,
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
});

export const stayRequestSchema = z.object({ trip: tripSchema });

export const draftRequestSchema = z.object({
  countries: z
    .array(z.string().regex(/^[A-Za-z]{2}$/))
    .min(1)
    .max(5),
  days: z.number().int().min(1).max(21),
  startDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  travelers: z.number().int().min(1).max(20),
  mode: travelModeSchema,
  pace: z.enum(PACES),
  interests: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length),
  exclusions: z.array(z.enum(EXCLUSIONS)).max(EXCLUSIONS.length).optional(),
  preferences: z.array(z.enum(EXPERIENCE_TYPES)).max(EXPERIENCE_TYPES.length).optional(),
  firstVisit: z.boolean().optional(),
  party: z.enum(["solo", "couple", "family", "friends"]).optional(),
  name: z.string().trim().max(80).optional(),
  originPlace: z.string().trim().max(80).nullish(),
  arrivalPlace: z.string().trim().max(80).nullish(),
  departurePlace: z.string().trim().max(80).nullish(),
  arrivalTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullish(),
  departureTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullish(),
  visitAllCountries: z.boolean().optional(),
  stayStyle: z.enum(["one-base", "few-bases", "flexible"]).optional(),
  walkingTolerance: z.enum(["low", "moderate", "high"]).optional(),
  maxTravelMin: z.number().int().min(30).max(360).nullish(),
  aiEngine: z.enum(["deepseek", "anthropic"]).optional(),
  aiModel: z.string().trim().min(1).max(80).optional(),
  earlyStarts: z.boolean().optional(),
  budget: z.enum(["budget", "moderate", "comfortable", "luxury"]).nullish(),
  instructions: z.string().trim().max(1500).optional(),
  planningMode: z.enum(PLANNING_MODES).optional(),
});

export const budgetRequestSchema = z.object({
  trip: tripSchema,
  currency: z.enum(CURRENCIES).default("CHF"),
  style: z.enum(["budget", "mid", "comfortable", "premium"]).default("mid"),
});
