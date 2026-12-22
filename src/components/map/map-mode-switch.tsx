"use client";

import { Box, Gamepad2, Globe2, Layers, Mountain, Palette } from "lucide-react";
import { usePathname } from "next/navigation";
import { Tooltip } from "@/components/ui/tooltip";
import { atlasMapMode, mapModeAfterSwitchClick } from "@/lib/maps/style";
import { cn } from "@/lib/utils";
import { useExploreHydrated, useExploreStore } from "@/stores/explore";

export function MapModeSwitch({ className, allowGlobe }: { className?: string; allowGlobe?: boolean }) {
  const pathname = usePathname();
  const globeAllowed = allowGlobe ?? pathname.startsWith("/explore");
  const { mapMode, setMapMode, terrain3d, setTerrain3d } = useExploreStore();
  const hydrated = useExploreHydrated();
  const shownMode = atlasMapMode(mapMode, globeAllowed);
  if (!hydrated) return null;
  return (
    <div className={cn("floating flex items-center gap-1 rounded-xl p-1", className)}>
      <div role="radiogroup" aria-label="Map style" className="flex">
        {(
          [
            { value: "globe", label: "Globe", icon: Globe2 },
            { value: "classic", label: "Classic", icon: Layers },
            { value: "terrain", label: "Terrain", icon: Mountain },
            { value: "illustrated", label: "Illustrated", icon: Palette },
            { value: "cartoon", label: "Cartoon", icon: Gamepad2 },
          ] as const
        )
          .filter(({ value }) => globeAllowed || value !== "globe")
          .map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={shownMode === value}
              aria-label={`${label} map`}
              onClick={() => {
                const next = mapModeAfterSwitchClick(mapMode, value, globeAllowed);
                if (next !== mapMode) setMapMode(next);
              }}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold transition-colors",
                shownMode === value ? "bg-pine text-paper" : "text-muted hover:text-pine",
              )}
            >
              <Icon className="size-3.5" />
              <span className="max-sm:hidden">{label}</span>
            </button>
          ))}
      </div>
      {mapMode === "terrain" && (
        <Tooltip content={terrain3d ? "Flatten map" : "Show 3D terrain"}>
          <button
            type="button"
            aria-pressed={terrain3d}
            aria-label="Toggle 3D terrain"
            onClick={() => setTerrain3d(!terrain3d)}
            className={cn(
              "flex h-8 items-center gap-1 rounded-[9px] px-2.5 text-[12px] font-bold transition-colors",
              terrain3d ? "bg-sand-50 text-[var(--tint-terrain)]" : "text-muted hover:text-pine",
            )}
          >
            <Box className="size-3.5" /> 3D
          </button>
        </Tooltip>
      )}
    </div>
  );
}
