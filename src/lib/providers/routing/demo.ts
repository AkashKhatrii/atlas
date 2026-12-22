import { haversineKm, schematicArc } from "@/lib/geo";
import type { TravelMode } from "@/features/itineraries/types";
import type { ProviderRoute, RouteRequest, RoutingProvider } from "@/features/routing/types";

/**
 * Schematic routing for development and testing. Distances are straight-line
 * distances multiplied by a typical detour factor; durations use average
 * speeds. Results are always flagged `verification: "demo"`.
 */
const PROFILE: Record<TravelMode, { detour: number; kmh: number; overheadMin: number }> = {
  driving: { detour: 1.35, kmh: 62, overheadMin: 5 },
  transit: { detour: 1.3, kmh: 55, overheadMin: 15 },
  cycling: { detour: 1.25, kmh: 16, overheadMin: 0 },
  walking: { detour: 1.2, kmh: 4.5, overheadMin: 0 },
};

export const demoRoutingProvider: RoutingProvider = {
  info: {
    id: "demo",
    name: "ATLAS demo routing",
    attribution: "Schematic estimate — not real directions",
  },
  ttlMinutes: 60 * 24,
  supports: () => true,
  async route(req: RouteRequest): Promise<ProviderRoute> {
    const p = PROFILE[req.mode];
    const distanceKm = haversineKm(req.from.coordinates, req.to.coordinates) * p.detour;
    const notes = ["Demo route: straight-line estimate with a typical detour factor. Not real directions or schedules."];
    if (req.mode === "walking" && distanceKm > 25) notes.push("This distance is impractical on foot.");
    if (req.mode === "cycling" && distanceKm > 120) notes.push("This is a long distance for a single day by bike.");
    return {
      fromSlug: req.from.slug,
      toSlug: req.to.slug,
      mode: req.mode,
      distanceKm: Math.round(distanceKm * 10) / 10,
      durationMin: Math.round((distanceKm / p.kmh) * 60 + p.overheadMin),
      geometry: schematicArc(req.from.coordinates, req.to.coordinates),
      fare: null,
      provider: this.info,
      verification: "demo",
      notes,
    };
  },
};
