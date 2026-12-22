import "server-only";
import { serverEnv } from "@/config/server-env";
import { resolvePlace } from "@/features/destinations/open-data";
import { legRequestId } from "@/features/itineraries/operations";
import type { TravelMode } from "@/features/itineraries/types";
import { haversineKm } from "@/lib/geo";
import { demoRoutingProvider } from "@/lib/providers/routing/demo";
import { createGoogleRoutesProvider } from "@/lib/providers/routing/google";
import { createOsrmProvider } from "@/lib/providers/routing/osrm";
import { swissTransitProvider } from "@/lib/providers/routing/swiss-transit";
import { estimateLegCost } from "./cost";
import type { RoutePoint, RouteRequest, RouteResult, RoutingProvider } from "./types";

/** Live providers in priority order; the demo provider is always the last resort. */
function liveProviders(): RoutingProvider[] {
  const list: RoutingProvider[] = [];
  if (serverEnv.googleRoutesKey) list.push(createGoogleRoutesProvider(serverEnv.googleRoutesKey));
  if (serverEnv.transitProvider === "swiss-opendata") list.push(swissTransitProvider);
  if (serverEnv.osrmBaseUrl) list.push(createOsrmProvider(serverEnv.osrmBaseUrl));
  return list;
}

export function routingCapabilities() {
  const providers = liveProviders();
  const modes: TravelMode[] = ["transit", "driving", "walking", "cycling"];
  return Object.fromEntries(
    modes.map((mode) => [
      mode,
      providers
        .filter((p) => (p.info.id === "swiss-opendata" ? mode === "transit" : p.info.id === "osrm" ? mode === "driving" : true))
        .map((p) => p.info.name),
    ]),
  ) as Record<TravelMode, string[]>;
}

// Small in-process cache with in-flight de-duplication. Results expire per provider TTL.
const cache = new Map<string, { value: RouteResult; expires: number }>();
const inflight = new Map<string, Promise<RouteResult>>();
const MAX_CACHE = 500;

/** Resolves a curated or open-data place to a routable point. */
export async function toRoutePoint(slug: string): Promise<RoutePoint | null> {
  const p = await resolvePlace(slug).catch(() => undefined);
  if (!p) return null;
  return { slug: p.slug, name: p.name, coordinates: p.coordinates, countryCode: p.countryCode, transitStop: p.transitStop };
}

export async function getRoute(req: RouteRequest): Promise<RouteResult> {
  const requestId = legRequestId({ fromSlug: req.from.slug, toSlug: req.to.slug, mode: req.mode, date: req.date ?? null });
  const hit = cache.get(requestId);
  if (hit && hit.expires > Date.now()) return { ...hit.value, cached: true };
  const pending = inflight.get(requestId);
  if (pending) return pending;

  const promise = resolveRoute(req, requestId).finally(() => inflight.delete(requestId));
  inflight.set(requestId, promise);
  return promise;
}

export const DEGRADED_TTL_MS = 45_000;

/** Below this straight-line distance a transit request is answered with a walk. */
const SHORT_HOP_KM = 1.2;

async function resolveRoute(original: RouteRequest, requestId: string): Promise<RouteResult> {
  const failures: string[] = [];
  const hopKm = haversineKm(original.from.coordinates, original.to.coordinates);
  const shortHop = original.mode === "transit" && hopKm < SHORT_HOP_KM;
  const req: RouteRequest = shortHop ? { ...original, mode: "walking" } : original;
  const extraNotes = shortHop ? [`These places are about ${Math.round(hopKm * 1000)} m apart, so the route is shown on foot.`] : [];
  const sharedStop = original.from.transitStop && original.from.transitStop === original.to.transitStop;
  if (!shortHop && req.mode === "transit" && sharedStop) {
    extraNotes.push(
      `Both places are reached from ${original.from.transitStop}. The local link (on foot, by funicular or cable car) isn't in the timetable data, so this is an estimate.`,
    );
  }
  const swissLeg = original.from.countryCode === "CH" && original.to.countryCode === "CH";
  if (!swissLeg && (req.mode === "transit" || req.mode === "driving")) {
    extraNotes.push("No cost estimate: ATLAS only has fare guidance for Switzerland so far.");
  }
  for (const provider of [...liveProviders().filter((p) => p.supports(req)), demoRoutingProvider]) {
    try {
      const route = await provider.route(req, AbortSignal.timeout(12_000));
      const now = Date.now();
      // Fallbacks caused by transient live-provider failures (often rate limits) are retried soon.
      const ttl = failures.length ? DEGRADED_TTL_MS : provider.ttlMinutes * 60_000;
      const result: RouteResult = {
        ...route,
        requestId,
        degraded: failures.length > 0 || undefined,
        // The per-km heuristics are Swiss rates; elsewhere there's no honest estimate to give.
        costEstimate: route.fare || !swissLeg ? null : estimateLegCost(route.mode, route.distanceKm),
        fetchedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + ttl).toISOString(),
        notes: [
          ...extraNotes,
          ...(failures.length ? [`Live routing unavailable (${failures.join("; ")}). Showing a fallback.`] : []),
          ...(route.notes ?? []),
        ],
      };
      if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
      cache.set(requestId, { value: result, expires: now + ttl });
      return result;
    } catch (error) {
      failures.push(`${provider.info.name}: ${(error as Error).message}`);
      console.warn(`[routing] ${provider.info.id} failed for ${requestId}:`, (error as Error).message);
    }
  }
  throw new Error(`All routing providers failed: ${failures.join("; ")}`);
}
