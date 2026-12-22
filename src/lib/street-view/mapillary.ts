/** Pure Mapillary URL / response helpers (safe in tests and client). */

export function mapillaryEmbedUrl(imageId: string): string {
  return `https://www.mapillary.com/embed?map_image_key=${encodeURIComponent(imageId)}&style=photo`;
}

export function mapillaryExternalUrl(imageId: string): string {
  return `https://www.mapillary.com/app/?pKey=${encodeURIComponent(imageId)}`;
}

export function pickMapillaryImage(body: unknown): { imageId: string; lat: number; lng: number } | null {
  if (!body || typeof body !== "object") return null;
  const rows = (body as { data?: unknown }).data;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const first = rows[0] as { id?: string; geometry?: { coordinates?: number[] } };
  if (!first?.id) return null;
  const coords = first.geometry?.coordinates;
  const lng = Array.isArray(coords) ? coords[0] : undefined;
  const lat = Array.isArray(coords) ? coords[1] : undefined;
  if (typeof lat !== "number" || typeof lng !== "number") {
    return { imageId: first.id, lat: NaN, lng: NaN };
  }
  return { imageId: first.id, lat, lng };
}
