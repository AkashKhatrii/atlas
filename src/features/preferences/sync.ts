"use client";

import { useEffect } from "react";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { useAuth } from "@/stores/auth";
import { usePreferences, type Preferences } from "@/stores/preferences";
import { toast } from "@/stores/toast";

type Synced = Omit<Preferences, "activeTripId">;

interface PreferenceRow {
  currency: Synced["currency"];
  distance_unit: Synced["distanceUnit"];
  default_mode: Synced["defaultMode"];
  travelers: number;
  budget_style: Synced["budgetStyle"];
}

const toRow = (p: Synced): PreferenceRow => ({
  currency: p.currency,
  distance_unit: p.distanceUnit,
  default_mode: p.defaultMode,
  travelers: p.travelers,
  budget_style: p.budgetStyle,
});

const fromRow = (r: PreferenceRow): Synced => ({
  currency: r.currency,
  distanceUnit: r.distance_unit,
  defaultMode: r.default_mode,
  travelers: r.travelers,
  budgetStyle: r.budget_style,
});

const pick = (p: Preferences): Synced => ({
  currency: p.currency,
  distanceUnit: p.distanceUnit,
  defaultMode: p.defaultMode,
  travelers: p.travelers,
  budgetStyle: p.budgetStyle,
});

/**
 * While signed in, preferences live in `user_preferences` (RLS: owner only).
 * The account's saved values win on sign-in; later changes are written back.
 */
export function usePreferenceSync() {
  const userId = useAuth((s) => s.session?.user.id);

  useEffect(() => {
    const db = getSupabaseBrowser();
    if (!db || !userId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let unsubscribe: (() => void) | undefined;

    const save = (prefs: Synced) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const { error } = await db
          .from("user_preferences")
          .upsert({ user_id: userId, ...toRow(prefs), updated_at: new Date().toISOString() });
        if (error) toast({ tone: "error", title: "Couldn't save your preferences", description: error.message });
      }, 600);
    };

    (async () => {
      const { data, error } = await db
        .from("user_preferences")
        .select("currency, distance_unit, default_mode, travelers, budget_style")
        .eq("user_id", userId)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        toast({ tone: "error", title: "Couldn't load your account preferences", description: error.message });
        return;
      }
      if (data) usePreferences.getState().set(fromRow(data as PreferenceRow));
      else save(pick(usePreferences.getState()));
      unsubscribe = usePreferences.subscribe((next, prev) => {
        if (JSON.stringify(pick(next)) !== JSON.stringify(pick(prev))) save(pick(next));
      });
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, [userId]);
}
