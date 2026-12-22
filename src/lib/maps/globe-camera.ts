import type { MapMode } from "./style";

export const EUROPE_VIEW = { center: [11.5, 50.2] as [number, number], zoom: 3.55 };
export const WORLD_MIN_ZOOM = 1;
export const GLOBE_ZOOM = 1.6;
export const GLOBE_MIN_ZOOM = 0.8;

export interface MapStartView {
  center: [number, number];
  zoom: number;
  minZoom: number;
}

/** First camera for a map. Globe starts zoomed out so the sphere is visible immediately. */
export function mapStartView(mode: MapMode): MapStartView {
  if (mode === "globe") {
    return { center: EUROPE_VIEW.center, zoom: GLOBE_ZOOM, minZoom: GLOBE_MIN_ZOOM };
  }
  return { center: EUROPE_VIEW.center, zoom: EUROPE_VIEW.zoom, minZoom: WORLD_MIN_ZOOM };
}
