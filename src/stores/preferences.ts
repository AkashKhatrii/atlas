"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { BudgetStyle } from "@/features/budget/compute";
import type { TravelMode } from "@/features/itineraries/types";
import type { DistanceUnit } from "@/lib/units";
import type { CurrencyCode } from "@/types/domain";

export interface Preferences {
  currency: CurrencyCode;
  distanceUnit: DistanceUnit;
  defaultMode: TravelMode;
  travelers: number;
  budgetStyle: BudgetStyle;
  /** Trip that "Add to trip" targets from the map. */
  activeTripId: string | null;
}

interface PreferencesState extends Preferences {
  set: (patch: Partial<Preferences>) => void;
}

export const DEFAULT_PREFERENCES: Preferences = {
  currency: "CHF",
  distanceUnit: "km",
  defaultMode: "transit",
  travelers: 2,
  budgetStyle: "mid",
  activeTripId: null,
};

export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      ...DEFAULT_PREFERENCES,
      set: (patch) => set(patch),
    }),
    { name: "atlas.preferences.v1", version: 1 },
  ),
);
