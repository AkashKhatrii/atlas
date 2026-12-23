import { schematicArc } from "@/lib/geo";
import { estimateJourney } from "@/features/transport/estimate";
import type { ProviderRoute, RoutingProvider } from "@/features/routing/types";
import { demoRoutingProvider } from "./demo";

/**
 * Fallback when no live provider answers: ATLAS's mode-aware transport model (high-speed and regional rail,
 * local transit, water buses, road transfers). Results are labelled `basis: "estimated"` and keep
 * `verification: "demo"`, so nothing downstream treats them as live directions or a timetable.
 * Points without place metadata get the schematic demo route instead.
 */
export const estimateRoutingProvider: RoutingProvider = {
  info: {
    id: "atlas-estimate",
    name: "ATLAS transport estimate",
    attribution: "Estimate from ATLAS's transport model — not a timetable or real directions",
  },
  ttlMinutes: 60 * 24,
  supports: (req) => Boolean(req.from.place && req.to.place),
  async route(req): Promise<ProviderRoute> {
    if (!req.from.place || !req.to.place) return demoRoutingProvider.route(req);
    const journey = estimateJourney(req.from.place, req.to.place, req.mode);
    return {
      fromSlug: req.from.slug,
      toSlug: req.to.slug,
      mode: req.mode,
      distanceKm: journey.distanceKm,
      durationMin: journey.totalMin,
      geometry: schematicArc(req.from.coordinates, req.to.coordinates),
      transfers: journey.transfers,
      fare: null,
      provider: this.info,
      verification: "demo",
      journey,
      notes: journey.notes,
    };
  },
};
