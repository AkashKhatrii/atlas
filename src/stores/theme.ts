"use client";

import { useEffect, useSyncExternalStore } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DARK_QUERY, THEME_STORAGE_KEY } from "@/lib/theme-boot";

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

interface ThemeState {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
}

export const useThemeStore = create<ThemeState>()(
  persist((set) => ({ theme: "system", setTheme: (theme) => set({ theme }) }), { name: THEME_STORAGE_KEY, version: 1 }),
);
function subscribeSystem(onChange: () => void) {
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function useSystemDark() {
  return useSyncExternalStore(
    subscribeSystem,
    () => window.matchMedia(DARK_QUERY).matches,
    () => false,
  );
}

export function resolveTheme(theme: ThemePreference, systemDark: boolean): ResolvedTheme {
  return theme === "system" ? (systemDark ? "dark" : "light") : theme;
}

export function useResolvedTheme(): ResolvedTheme {
  const theme = useThemeStore((s) => s.theme);
  return resolveTheme(theme, useSystemDark());
}

/** Mirrors the resolved theme onto <html>; the boot script has already applied it before first paint. */
export function useApplyTheme() {
  // Reads the media query directly: the hydration-time server snapshot would briefly report "light".
  const theme = useThemeStore((s) => s.theme);
  useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(theme, window.matchMedia(DARK_QUERY).matches);
      const root = document.documentElement;
      root.classList.toggle("dark", resolved === "dark");
      root.style.colorScheme = resolved;
    };
    apply();
    return subscribeSystem(apply);
  }, [theme]);
}