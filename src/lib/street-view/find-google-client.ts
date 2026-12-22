import { publicEnv } from "@/config/env";
import { bearingDegrees, haversineKm } from "@/lib/geo";
import { googleEmbedUrl, googleExternalUrl } from "@/lib/street-view/google";
import { loadGoogleMaps } from "@/lib/street-view/load-google-maps";
import type { StreetViewResult } from "@/lib/street-view/types";

export type VirtualVisitMode = "overview" | "street";

const STREET_RADII_M = [75, 120, 150];
const STREET_MAX_DISTANCE_M = 150;

const OVERVIEW_AT_PLACE_RADII_M = [400, 1000, 2000];
const OVERVIEW_LOOKOUT_OFFSET_M = 700;
const OVERVIEW_LOOKOUT_RADIUS_M = 550;
const OVERVIEW_MAX_DISTANCE_M = 2000;
/** Stop early once we have a solid lookout (not curb-side). */
const OVERVIEW_GOOD_ENOUGH = 1150;

type Candidate = {
  camera: { lat: number; lng: number };
  panoId: string;
  distanceM: number;
  heading: number;
};

function offsetLatLng(lat: number, lng: number, distanceM: number, bearingDeg: number): { lat: number; lng: number } {
  const R = 6_371_000;
  const δ = distanceM / R;
  const θ = (bearingDeg * Math.PI) / 180;
  const φ1 = (lat * Math.PI) / 180;
  const λ1 = (lng * Math.PI) / 180;
  const sinφ2 = Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ);
  const φ2 = Math.asin(sinφ2);
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: (φ2 * 180) / Math.PI, lng: (((λ2 * 180) / Math.PI + 540) % 360) - 180 };
}

async function getPanoramaAt(
  service: google.maps.StreetViewService,
  maps: typeof google.maps,
  location: { lat: number; lng: number },
  radius: number,
  preference: google.maps.StreetViewPreference,
  source?: google.maps.StreetViewSource,
): Promise<google.maps.StreetViewPanoramaData | null> {
  return new Promise((resolve) => {
    const request: google.maps.StreetViewLocationRequest = {
      location,
      radius,
      preference,
    };
    if (source !== undefined) request.source = source;
    service.getPanorama(request, (result, status) => {
      if (status === maps.StreetViewStatus.OK && result) resolve(result);
      else resolve(null);
    });
  });
}

function toCandidate(
  data: google.maps.StreetViewPanoramaData,
  requested: { lat: number; lng: number },
  maxDistanceM: number,
): Candidate | null {
  if (!data.location?.latLng || !data.location.pano) return null;
  const camera = { lat: data.location.latLng.lat(), lng: data.location.latLng.lng() };
  const distanceM = Math.round(haversineKm(requested, camera) * 1000);
  if (distanceM > maxDistanceM) return null;
  return {
    camera,
    panoId: data.location.pano,
    distanceM,
    heading: bearingDegrees(camera, requested),
  };
}

function resultFromCandidate(key: string, c: Candidate): StreetViewResult {
  return {
    source: "google",
    embedUrl: googleEmbedUrl({
      key,
      panoId: c.panoId,
      lat: c.camera.lat,
      lng: c.camera.lng,
      heading: c.heading,
    }),
    externalUrl: googleExternalUrl(c.camera),
    panoId: c.panoId,
    camera: c.camera,
    distanceM: c.distanceM,
    heading: c.heading,
  };
}

/** Higher is better for a wide “from above” feel. */
export function scoreOverview(c: { distanceM: number }): number {
  const d = c.distanceM;
  if (d < 40) return d; // almost on the pin — usually street-level
  if (d <= 900) return 1000 + d; // lookout band
  return 2000 - (d - 900); // still ok farther out, taper off
}

function bestOf(candidates: Candidate[]): Candidate | null {
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => scoreOverview(b) - scoreOverview(a))[0] ?? null;
}

/**
 * Finds a Google panorama with the Maps JavaScript StreetViewService.
 * - street: nearest outdoor camera close to the click
 * - overview: wider search for Photo Spheres / lookouts aimed at the place
 */
export async function findGoogleStreetViewClient(
  lat: number,
  lng: number,
  mode: VirtualVisitMode = "street",
): Promise<StreetViewResult | null> {
  const key = publicEnv.googleMapsKey;
  if (!key) return null;

  const maps = await loadGoogleMaps();
  const service = new maps.StreetViewService();
  const requested = { lat, lng };

  if (mode === "street") {
    for (const radius of STREET_RADII_M) {
      for (const source of [maps.StreetViewSource.OUTDOOR, undefined] as const) {
        const data = await getPanoramaAt(
          service,
          maps,
          requested,
          radius,
          maps.StreetViewPreference.NEAREST,
          source,
        );
        if (!data) continue;
        const candidate = toCandidate(data, requested, STREET_MAX_DISTANCE_M);
        if (candidate) return resultFromCandidate(key, candidate);
      }
    }
    return null;
  }

  const seen = new Set<string>();
  const candidates: Candidate[] = [];

  const push = (data: google.maps.StreetViewPanoramaData | null) => {
    if (!data) return;
    const candidate = toCandidate(data, requested, OVERVIEW_MAX_DISTANCE_M);
    if (!candidate || seen.has(candidate.panoId)) return;
    seen.add(candidate.panoId);
    candidates.push(candidate);
  };

  // Phase 1: around the place — DEFAULT includes user Photo Spheres.
  for (const radius of OVERVIEW_AT_PLACE_RADII_M) {
    push(
      await getPanoramaAt(service, maps, requested, radius, maps.StreetViewPreference.BEST, undefined),
    );
    const best = bestOf(candidates);
    if (best && scoreOverview(best) >= OVERVIEW_GOOD_ENOUGH) {
      return resultFromCandidate(key, best);
    }
  }

  // Phase 2: four lookout probes around the place (hillside spheres).
  await Promise.all(
    [0, 90, 180, 270].map(async (bearing) => {
      const point = offsetLatLng(lat, lng, OVERVIEW_LOOKOUT_OFFSET_M, bearing);
      push(
        await getPanoramaAt(
          service,
          maps,
          point,
          OVERVIEW_LOOKOUT_RADIUS_M,
          maps.StreetViewPreference.BEST,
          undefined,
        ),
      );
    }),
  );

  // Phase 3: official outdoor only if we still have nothing useful.
  if (candidates.length === 0 || scoreOverview(bestOf(candidates)!) < 100) {
    for (const radius of OVERVIEW_AT_PLACE_RADII_M) {
      push(
        await getPanoramaAt(
          service,
          maps,
          requested,
          radius,
          maps.StreetViewPreference.BEST,
          maps.StreetViewSource.OUTDOOR,
        ),
      );
    }
  }

  const best = bestOf(candidates);
  return best ? resultFromCandidate(key, best) : null;
}
