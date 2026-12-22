/** Pure Google Street View URL / metadata helpers (safe in tests and client). */

export function googleEmbedUrl(opts: {
  key: string;
  /** Prefer the exact panorama id from Metadata so the iframe matches the pin. */
  panoId?: string;
  lat?: number;
  lng?: number;
  heading?: number;
  fov?: number;
}): string {
  const params = new URLSearchParams({ key: opts.key, fov: String(opts.fov ?? 80), pitch: "0" });
  if (opts.panoId) params.set("pano", opts.panoId);
  if (typeof opts.lat === "number" && typeof opts.lng === "number") {
    params.set("location", `${opts.lat},${opts.lng}`);
  }
  if (typeof opts.heading === "number" && Number.isFinite(opts.heading)) {
    params.set("heading", opts.heading.toFixed(1));
  }
  return `https://www.google.com/maps/embed/v1/streetview?${params}`;
}

export function googleExternalUrl({ lat, lng }: { lat: number; lng: number }): string {
  const params = new URLSearchParams({
    api: "1",
    map_action: "pano",
    viewpoint: `${lat},${lng}`,
  });
  return `https://www.google.com/maps/@?${params}`;
}

export type GoogleMetadataParse =
  | { ok: true; lat: number; lng: number; panoId?: string }
  | { ok: false; reason: "denied" | "empty" | "error" };

export function parseGoogleMetadata(body: unknown): { lat: number; lng: number; panoId?: string } | null {
  const parsed = parseGoogleMetadataDetailed(body);
  return parsed.ok ? { lat: parsed.lat, lng: parsed.lng, panoId: parsed.panoId } : null;
}

export function parseGoogleMetadataDetailed(body: unknown): GoogleMetadataParse {
  if (!body || typeof body !== "object") return { ok: false, reason: "error" };
  const status = (body as { status?: string }).status;
  if (status === "REQUEST_DENIED" || status === "OVER_QUERY_LIMIT") return { ok: false, reason: "denied" };
  if (status !== "OK") return { ok: false, reason: "empty" };
  const location = (body as { location?: { lat?: number; lng?: number } }).location;
  if (typeof location?.lat !== "number" || typeof location?.lng !== "number") return { ok: false, reason: "error" };
  const panoId = (body as { pano_id?: string }).pano_id;
  return { ok: true, lat: location.lat, lng: location.lng, panoId: typeof panoId === "string" ? panoId : undefined };
}
