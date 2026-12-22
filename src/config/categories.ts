import type { Category } from "@/types/domain";

export interface CategoryStyle {
  label: string;
  plural: string;
  /** Marker fill. Muted, cartographic tones — never neon. */
  color: string;
}

export const CATEGORY_STYLES: Record<Category, CategoryStyle> = {
  city: { label: "City & town", plural: "Cities & towns", color: "#263C30" },
  beach: { label: "Beach & island", plural: "Beaches & islands", color: "#C2705A" },
  nature: { label: "Natural attraction", plural: "Nature", color: "#5E7F55" },
  mountain: { label: "Mountain", plural: "Mountains", color: "#6B6259" },
  lake: { label: "Lake", plural: "Lakes", color: "#4F7C8C" },
  museum: { label: "Museum", plural: "Museums", color: "#7A5C74" },
  landmark: { label: "Historical landmark", plural: "Landmarks", color: "#9A6B3F" },
  viewpoint: { label: "Scenic viewpoint", plural: "Viewpoints", color: "#B08A4F" },
};

/** Minimum map zoom at which a place appears, by kind and editorial priority. */
export function minZoomFor(kind: "destination" | "attraction", priority: 1 | 2 | 3): number {
  if (kind === "destination") return priority === 1 ? 0 : priority === 2 ? 6.5 : 7.5;
  return priority === 1 ? 7.2 : priority === 2 ? 8.4 : 9.6;
}
