import { z } from "zod";
import { travelModeSchema } from "@/lib/validation/trip";
import { createTrip, newStop } from "./operations";
import type { Trip } from "./types";

/**
 * Share links carry the trip itself, compressed into the URL fragment, so they
 * work for guest trips with no account or database. Fragments never reach the
 * server. Expenses, the trip's own notes and per-stop notes are left out.
 */

const slug = z.string().regex(/^[a-z0-9-]{1,80}$/);

const sharedTripSchema = z.object({
  v: z.literal(1),
  name: z.string().min(1).max(120),
  start: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  travelers: z.number().int().min(1).max(50),
  rooms: z.number().int().min(1).max(50).optional(),
  mode: travelModeSchema,
  legModes: z.record(z.string().max(170), travelModeSchema),
  days: z
    .array(
      z.object({
        stops: z.array(slug).max(30),
        stay: slug.optional(),
        note: z.string().max(2000).optional(),
      }),
    )
    .min(1)
    .max(60),
});

export type SharedTrip = z.infer<typeof sharedTripSchema>;

export function toShared(trip: Trip): SharedTrip {
  return {
    v: 1,
    name: trip.name,
    start: trip.startDate,
    travelers: trip.travelers,
    ...(trip.rooms ? { rooms: trip.rooms } : {}),
    mode: trip.defaultMode,
    legModes: trip.legModes,
    days: trip.days.map((d) => ({
      stops: d.stops.map((s) => s.placeSlug),
      ...(d.stay ? { stay: d.stay } : {}),
      ...(d.note ? { note: d.note } : {}),
    })),
  };
}

/** A fresh, editable trip (new ids) from a shared snapshot. */
export function fromShared(shared: SharedTrip): Trip {
  const base = createTrip({
    name: shared.name,
    startDate: shared.start,
    travelers: shared.travelers,
    defaultMode: shared.mode,
    dayCount: shared.days.length,
  });
  return {
    ...base,
    ...(shared.rooms ? { rooms: shared.rooms } : {}),
    legModes: shared.legModes,
    days: base.days.map((day, i) => {
      const d = shared.days[i];
      return {
        ...day,
        stops: d.stops.map(newStop),
        ...(d.stay ? { stay: d.stay } : {}),
        ...(d.note ? { note: d.note } : {}),
      };
    }),
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encodeShare(trip: Trip): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(toShared(trip)));
  return toBase64Url(await pipe(json, new CompressionStream("deflate-raw")));
}

/** Returns null for anything that isn't a valid ATLAS share code. */
export async function decodeShare(code: string): Promise<SharedTrip | null> {
  try {
    const json = new TextDecoder().decode(await pipe(fromBase64Url(code), new DecompressionStream("deflate-raw")));
    const parsed = sharedTripSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function shareUrl(trip: Trip, origin: string): Promise<string> {
  return `${origin}/share#t=${await encodeShare(trip)}`;
}

/** Reads the code from a `#t=…` fragment. */
export function shareCodeFromHash(hash: string): string | null {
  const match = /(?:^#|&)t=([A-Za-z0-9_-]+)/.exec(hash);
  return match ? match[1] : null;
}
