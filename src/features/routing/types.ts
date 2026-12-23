import type { TravelMode } from "@/features/itineraries/types";
import type { TransportPlace } from "@/features/transport/estimate";
import type { Journey, JourneyBasis } from "@/features/transport/types";
import type { LngLat, PriceInfo } from "@/types/domain";

export interface RoutePoint {
  slug: string;
  name: string;
  coordinates: LngLat;
  countryCode: string;
  transitStop?: string;
  /** Place metadata for mode-aware estimates; server-side only. */
  place?: TransportPlace;
}

export interface RouteRequest {
  from: RoutePoint;
  to: RoutePoint;
  mode: TravelMode;
  /** YYYY-MM-DD; departure time defaults to 09:00 local. */
  date?: string | null;
}

export interface RouteSection {
  kind: "ride" | "walk";
  label: string;
  /** Timetable product category, e.g. "IR", "B", "PB". */
  category?: string;
  from: string;
  to: string;
  departure?: string;
  arrival?: string;
  operator?: string;
}

/**
 * `live`  — computed by a real routing / timetable provider.
 * `demo`  — not live: an ATLAS estimate (see `basis`), never real directions or a timetable.
 */
export type RouteVerification = "live" | "demo";

export interface ProviderInfo {
  id: string;
  name: string;
  attribution: string;
  url?: string;
}

export interface RouteResult {
  requestId: string;
  fromSlug: string;
  toSlug: string;
  mode: TravelMode;
  distanceKm: number;
  durationMin: number;
  /** [lng, lat] pairs. */
  geometry: [number, number][];
  departure?: string;
  arrival?: string;
  transfers?: number;
  sections?: RouteSection[];
  /** For scheduled transit: whether times are for the trip date or a reference date. */
  scheduleBasis?: "requested-date" | "reference-date";
  /** Only set when the provider returned an authoritative fare. */
  fare: PriceInfo | null;
  /** Heuristic cost guidance, always labelled as an estimate. */
  costEstimate: PriceInfo | null;
  provider: ProviderInfo;
  verification: RouteVerification;
  /** Door-to-door breakdown; `durationMin` is its `totalMin`. */
  journey?: Journey;
  /** Whether times are a timetable, an estimate or schematic only. */
  basis?: JourneyBasis;
  /** True when this result was served from the in-process route cache. */
  cached?: boolean;
  /** A live provider failed and this is a fallback; worth asking again shortly. */
  degraded?: boolean;
  fetchedAt: string;
  /** When this result should be considered stale. Routes are never permanent. */
  expiresAt: string;
  notes: string[];
}

export type ProviderRoute = Omit<RouteResult, "requestId" | "costEstimate" | "fetchedAt" | "expiresAt" | "notes" | "basis"> & {
  notes?: string[];
};

export interface RoutingProvider {
  info: ProviderInfo;
  supports(req: RouteRequest): boolean;
  route(req: RouteRequest, signal?: AbortSignal): Promise<ProviderRoute>;
  /** How long results stay fresh, in minutes. */
  ttlMinutes: number;
}
