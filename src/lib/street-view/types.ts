import { z } from "zod";

const cameraSchema = z.object({
  lat: z.number(),
  lng: z.number(),
});

export const streetViewResultSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("google"),
    embedUrl: z.string().url(),
    externalUrl: z.string().url(),
    /** Exact panorama id for the Maps JavaScript Street View viewer. */
    panoId: z.string().optional(),
    /** Where the street camera actually stands. */
    camera: cameraSchema,
    /** Metres from the requested point to the camera. */
    distanceM: z.number().nonnegative(),
    /** Compass heading the viewer opens with (toward the click / place). */
    heading: z.number().min(0).max(360).optional(),
  }),
  z.object({
    source: z.literal("mapillary"),
    imageId: z.string().min(1),
    embedUrl: z.string().url(),
    externalUrl: z.string().url(),
    camera: cameraSchema,
    distanceM: z.number().nonnegative(),
  }),
  z.object({
    source: z.literal(null),
    reason: z.string().min(1),
  }),
]);

export type StreetViewResult = z.infer<typeof streetViewResultSchema>;

export type StreetViewSource = "google" | "mapillary";
