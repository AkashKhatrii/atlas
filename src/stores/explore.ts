"use client";

import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ContinentId } from "@/lib/maps/continents";
import { readPersistedMapMode } from "@/lib/maps/map-boot";
import type { MapMode } from "@/lib/maps/style";
import type { Category } from "@/types/domain";

export { readPersistedMapMode };

/** True after the saved map look has been restored, so the first map is not created as Classic. */
export function useExploreHydrated() {
  return useSyncExternalStore(
    (onStoreChange) => useExploreStore.persist.onFinishHydration(onStoreChange),
    () => useExploreStore.persist.hasHydrated(),
    () => false,
  );
}

export type MapFocus =
  | { kind: "bounds"; bounds: [[number, number], [number, number]]; maxZoom?: number; key: number; duration?: number }
  | { kind: "point"; center: [number, number]; zoom: number; key: number; duration?: number };

/** Interaction state for the map UI. Itinerary data lives in TanStack Query, not here. */
interface ExploreState {
  selectedSlug: string | null;
  hoveredSlug: string | null;
  selectedCountry: string | null;
  categories: Category[];
  mapMode: MapMode;
  terrain3d: boolean;
  continent: ContinentId;
  focus: MapFocus | null;
  navCollapsed: boolean;
  assistantOpen: boolean;

  selectPlace: (slug: string | null) => void;
  hoverPlace: (slug: string | null) => void;
  selectCountry: (code: string | null) => void;
  toggleCategory: (c: Category) => void;
  clearCategories: () => void;
  setMapMode: (m: MapMode) => void;
  setTerrain3d: (v: boolean) => void;
  setContinent: (c: ContinentId) => void;
  focusOn: (focus: Omit<Extract<MapFocus, { kind: "bounds" }>, "key"> | Omit<Extract<MapFocus, { kind: "point" }>, "key">) => void;
  setNavCollapsed: (v: boolean) => void;
  setAssistantOpen: (v: boolean) => void;
}

let focusKey = 0;

export const useExploreStore = create<ExploreState>()(
  persist(
    (set) => ({
      selectedSlug: null,
      hoveredSlug: null,
      selectedCountry: null,
      categories: [],
      mapMode: "classic",
      terrain3d: false,
      continent: "europe",
      focus: null,
      navCollapsed: false,
      assistantOpen: false,

      selectPlace: (slug) => set({ selectedSlug: slug }),
      hoverPlace: (slug) => set({ hoveredSlug: slug }),
      selectCountry: (code) => set({ selectedCountry: code }),
      toggleCategory: (c) =>
        set((s) => ({ categories: s.categories.includes(c) ? s.categories.filter((x) => x !== c) : [...s.categories, c] })),
      clearCategories: () => set({ categories: [] }),
      setMapMode: (mapMode) => set((s) => ({ mapMode, terrain3d: mapMode === "terrain" && s.terrain3d })),
      setTerrain3d: (terrain3d) => set({ terrain3d }),
      setContinent: (continent) => set({ continent, selectedCountry: null }),
      focusOn: (focus) => set({ focus: { ...focus, key: ++focusKey } as MapFocus }),
      setNavCollapsed: (navCollapsed) => set({ navCollapsed }),
      setAssistantOpen: (assistantOpen) => set({ assistantOpen }),
    }),
    {
      name: "atlas.map.v1",
      version: 1,
      // Only the look of the map is remembered; selection and camera are per visit.
      partialize: (s) => ({ mapMode: s.mapMode, terrain3d: s.terrain3d, continent: s.continent }),
    },
  ),
);
