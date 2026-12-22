import "server-only";

import { bearingDegrees, haversineKm } from "@/lib/geo";
import { googleEmbedUrl, googleExternalUrl, parseGoogleMetadataDetailed } from "@/lib/street-view/google";
import type { StreetViewResult } from "@/lib/street-view/types";

const METADATA = "https://maps.googleapis.com/maps/api/streetview/metadata";
/** Prefer a camera close to the click so the view matches the pin. */
export const GOOGLE_STREET_VIEW_RADIUS_M = 75;
const GOOGLE_STREET_VIEW_WIDE_RADIUS_M = 120;
/** Reject panoramas farther than this — better empty than a misleading far view. */
const MAX_DISTANCE_M = 150;

export class GoogleStreetViewConfigError extends Error {
  constructor(message = "Google Street View API not enabled for this key") {
    super(message);
    this.name = "GoogleStreetViewConfigError";
  }
}

async function metadataLookup(
  lat: number,
  lng: number,
  key: string,
  opts: { radius: number; outdoor?: boolean },
  fetchImpl: typeof fetch,
): Promise<{ lat: number; lng: number; panoId?: string } | "denied" | null> {
  const params = new URLSearchParams({
    location: `${lat},${lng}`,
    radius: String(opts.radius),
    key,
  });
  if (opts.outdoor) params.set("source", "outdoor");
  const res = await fetchImpl(`${METADATA}?${params}`, { next: { revalidate: 86400 } });
  if (!res.ok) return null;
  const parsed = parseGoogleMetadataDetailed(await res.json());
  if (!parsed.ok) return parsed.reason === "denied" ? "denied" : null;
  return { lat: parsed.lat, lng: parsed.lng, panoId: parsed.panoId };
}

/** Nearest Google Street View panorama, aimed toward the requested point. */
export async function lookupGoogleStreetView(
  lat: number,
  lng: number,
  key: string,
  fetchImpl: typeof fetch = fetch,
): Promise<StreetViewResult | null> {
  const requested = { lat, lng };
  const attempts = [
    { radius: GOOGLE_STREET_VIEW_RADIUS_M, outdoor: true },
    { radius: GOOGLE_STREET_VIEW_RADIUS_M, outdoor: false },
    { radius: GOOGLE_STREET_VIEW_WIDE_RADIUS_M, outdoor: false },
  ];
  let pano: { lat: number; lng: number; panoId?: string } | null = null;
  for (const attempt of attempts) {
    const hit = await metadataLookup(lat, lng, key, attempt, fetchImpl);
    if (hit === "denied") throw new GoogleStreetViewConfigError();
    if (hit) {
      pano = hit;
      break;
    }
  }
  if (!pano) return null;

  const camera = { lat: pano.lat, lng: pano.lng };
  const distanceM = Math.round(haversineKm(requested, camera) * 1000);
  if (distanceM > MAX_DISTANCE_M) return null;

  const heading = bearingDegrees(camera, requested);
  return {
    source: "google",
    embedUrl: googleEmbedUrl({
      key,
      panoId: pano.panoId,
      lat: camera.lat,
      lng: camera.lng,
      heading,
    }),
    externalUrl: googleExternalUrl(camera),
    panoId: pano.panoId,
    camera,
    distanceM,
    heading,
  };
}
