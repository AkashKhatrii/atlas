"use client";

import { Box, Gamepad2, Globe2, Layers, Mountain, Palette } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useExploreStore } from "@/stores/explore";

export function MapModeSwitch({ className }: { className?: string }) {
  const { mapMode, setMapMode, terrain3d, setTerrain3d } = useExploreStore();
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
        ).map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mapMode === value}
            aria-label={`${label} map`}
            onClick={() => setMapMode(value)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-semibold transition-colors",
              mapMode === value ? "bg-pine text-paper" : "text-muted hover:text-pine",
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
              terrain3d ? "bg-sand-50 text-[#7a5a2a]" : "text-muted hover:text-pine",
            )}
          >
            <Box className="size-3.5" /> 3D
          </button>
        </Tooltip>
      )}
    </div>
  );
}
