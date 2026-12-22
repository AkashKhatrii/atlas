import "server-only";

import { haversineKm } from "@/lib/geo";
import { mapillaryEmbedUrl, mapillaryExternalUrl, pickMapillaryImage } from "@/lib/street-view/mapillary";
import type { StreetViewResult } from "@/lib/street-view/types";

const GRAPH = "https://graph.mapillary.com/images";
/** Mapillary radius search max is 50 m. */
export const MAPILLARY_RADIUS_M = 50;
/** Small bbox fallback (~90 m half-width) — never multi-km. */
const BBOX_DELTA = 0.0008;
const MAX_DISTANCE_M = 150;

async function queryMapillary(
  token: string,
  params: URLSearchParams,
  fetchImpl: typeof fetch,
): Promise<{ imageId: string; lat: number; lng: number } | null> {
  params.set("access_token", token);
  params.set("fields", "id,geometry,captured_at,is_pano");
  params.set("limit", "1");
  const res = await fetchImpl(`${GRAPH}?${params}`, {
    headers: { Authorization: `OAuth ${token}` },
    next: { revalidate: 86400 },
  });
  if (!res.ok) return null;
  return pickMapillaryImage(await res.json());
}

/** Nearest Mapillary image close to the requested point. */
export async function lookupMapillary(
  lat: number,
  lng: number,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<StreetViewResult | null> {
  const requested = { lat, lng };
  const radius = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
    radius: String(MAPILLARY_RADIUS_M),
  });
  let hit = await queryMapillary(token, radius, fetchImpl);
  if (!hit) {
    const bbox = new URLSearchParams({
      bbox: [lng - BBOX_DELTA, lat - BBOX_DELTA, lng + BBOX_DELTA, lat + BBOX_DELTA].join(","),
    });
    hit = await queryMapillary(token, bbox, fetchImpl);
  }
  if (!hit || !Number.isFinite(hit.lat) || !Number.isFinite(hit.lng)) return null;

  const camera = { lat: hit.lat, lng: hit.lng };
  const distanceM = Math.round(haversineKm(requested, camera) * 1000);
  if (distanceM > MAX_DISTANCE_M) return null;

  return {
    source: "mapillary",
    imageId: hit.imageId,
    embedUrl: mapillaryEmbedUrl(hit.imageId),
    externalUrl: mapillaryExternalUrl(hit.imageId),
    camera,
    distanceM,
  };
}
