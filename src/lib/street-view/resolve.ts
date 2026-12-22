import type { StreetViewSource } from "./types";

/** Prefer Google when its key exists; otherwise Mapillary; otherwise none. */
export function chooseStreetViewSource(opts: { googleAvailable: boolean; mapillaryAvailable: boolean }): StreetViewSource | null {
  if (opts.googleAvailable) return "google";
  if (opts.mapillaryAvailable) return "mapillary";
  return null;
}

export function emptyStreetViewReason(
  kind: "not_configured" | "none_nearby" | "provider_error" | "google_api_not_enabled" | "no_overview",
): string {
  switch (kind) {
    case "not_configured":
      return "Street-level view is not configured yet. Add a Google Maps or Mapillary key to enable Visit virtually.";
    case "none_nearby":
      return "No street-level view near this place yet — common for mountain peaks and spots away from a road. Try a town or city centre, or use the photos on this card.";
    case "provider_error":
      return "Couldn’t load a street-level view right now. Try again in a moment, or use the photos on this card.";
    case "google_api_not_enabled":
      return "Your Google key can’t use Street View yet. In Google Cloud, enable Maps JavaScript API, allow it under the key’s API restrictions, then hard-refresh. Street View Static API is optional if the interactive viewer is used.";
    case "no_overview":
      return "No wide Photo Sphere near this place yet. Try Street for a road-level walk, or click a lookout on the map.";
  }
}

export function sourceLabel(source: StreetViewSource): string {
  return source === "google" ? "Google Street View" : "Mapillary";
}
