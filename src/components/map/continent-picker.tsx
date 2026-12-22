"use client";

import { Check, ChevronDown, Earth } from "lucide-react";
import { DropdownMenu as DM } from "radix-ui";
import { CONTINENTS, continentById, CURATED_CONTINENTS } from "@/lib/maps/continents";
import { cn } from "@/lib/utils";
import { useExploreHydrated, useExploreStore } from "@/stores/explore";

export function ContinentPicker({ className }: { className?: string }) {
  const { continent, setContinent } = useExploreStore();
  const hydrated = useExploreHydrated();
  if (!hydrated) return null;
  return (
    <DM.Root>
      <DM.Trigger
        aria-label={`Region: ${continentById(continent).name}`}
        className={cn(
          "floating flex h-10 items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-bold text-pine outline-none hover:text-forest focus-visible:ring-2 focus-visible:ring-forest/40",
          className,
        )}
      >
        <Earth className="size-4 text-forest" />
        {continentById(continent).name}
        <ChevronDown className="size-3.5 text-faint" />
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={6} className="panel z-[60] w-56 p-1">
          <DM.Label className="px-2 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-faint">Show on the map</DM.Label>
          <DM.RadioGroup value={continent} onValueChange={(v) => setContinent(v as typeof continent)}>
            {CONTINENTS.map((c) => (
              <DM.RadioItem
                key={c.id}
                value={c.id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none data-[highlighted]:bg-sage-50"
              >
                <span className="grid size-4 place-items-center">
                  <DM.ItemIndicator>
                    <Check className="size-3.5 text-forest" />
                  </DM.ItemIndicator>
                </span>
                <span className="flex-1">{c.name}</span>
                {!CURATED_CONTINENTS.has(c.id) && <span className="text-[11px] text-faint">search only</span>}
              </DM.RadioItem>
            ))}
          </DM.RadioGroup>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
