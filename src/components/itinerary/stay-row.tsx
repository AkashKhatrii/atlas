"use client";

import { BedDouble, Check, ChevronDown, RotateCcw } from "lucide-react";
import { DropdownMenu as DM } from "radix-ui";
import { Badge } from "@/components/ui/badge";
import type { PlaceSummary } from "@/features/destinations/summary";
import type { NightStay } from "@/features/itineraries/types";
import { haversineKm } from "@/lib/geo";
import { formatDistance, type DistanceUnit } from "@/lib/units";
import { cn } from "@/lib/utils";

/** Towns within this distance of the day's end are offered as stays. */
const PICKER_RADIUS_KM = 60;
const PICKER_LIMIT = 8;

/** Where the night after a day is spent, with a picker for nearby towns. */
export function StayRow({
  night,
  stay,
  anchor,
  places,
  allPlaces,
  unit,
  onChange,
}: {
  /** 1-based night number. */
  night: number;
  stay: NightStay | null;
  /** Where the day ends; nearby towns are measured from here. */
  anchor: PlaceSummary | undefined;
  places: Map<string, PlaceSummary>;
  allPlaces: PlaceSummary[];
  unit: DistanceUnit;
  onChange: (slug: string | null) => void;
}) {
  const place = stay ? places.get(stay.slug) : undefined;
  const from = anchor ?? place;
  const options = from
    ? allPlaces
        .filter((p) => p.kind === "destination")
        .map((p) => ({ p, km: haversineKm(from.coordinates, p.coordinates) }))
        .filter(({ p, km }) => km <= PICKER_RADIUS_KM || p.slug === stay?.slug)
        .sort((a, b) => a.km - b.km)
        .slice(0, PICKER_LIMIT)
    : [];

  return (
    <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-line bg-paper px-3 py-2" data-stay-night={night}>
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-sage-50 text-forest">
        <BedDouble className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-faint">Night {night}</p>
        <p className="truncate text-[13.5px] font-bold text-ink">
          {place ? `Stay in ${place.name}` : <span className="font-semibold text-muted">Add a stop to plan where you’ll stay</span>}
        </p>
      </div>
      {place && !stay?.chosen && (
        <Badge tone="estimate" title="ATLAS’s guess: the last town you visit. Pick a stay or use Plan stays.">
          Suggested
        </Badge>
      )}
      {options.length > 0 && (
        <DM.Root>
          <DM.Trigger
            aria-label={`Change where you stay on night ${night}`}
            className="flex h-8 items-center gap-1 rounded-lg px-2 text-[12px] font-bold text-forest hover:bg-sage-50 data-[state=open]:bg-sage-50"
          >
            Change <ChevronDown className="size-3.5" />
          </DM.Trigger>
          <DM.Portal>
            <DM.Content align="end" sideOffset={4} className="panel z-[60] w-64 p-1">
              <DM.Label className="px-2 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Stay near {from?.name}</DM.Label>
              {options.map(({ p, km }) => (
                <DM.Item
                  key={p.slug}
                  onSelect={() => onChange(p.slug)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none data-[highlighted]:bg-sage-50",
                    p.slug === stay?.slug && "font-bold text-pine",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className="text-[11.5px] tabular-nums text-faint">{km < 0.5 ? "here" : formatDistance(km, unit)}</span>
                  {p.slug === stay?.slug && <Check className="size-3.5" aria-hidden />}
                </DM.Item>
              ))}
              {stay?.chosen && (
                <>
                  <DM.Separator className="my-1 h-px bg-line" />
                  <DM.Item
                    onSelect={() => onChange(null)}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-muted outline-none data-[highlighted]:bg-sage-50"
                  >
                    <RotateCcw className="size-3.5" aria-hidden /> Let ATLAS suggest
                  </DM.Item>
                </>
              )}
            </DM.Content>
          </DM.Portal>
        </DM.Root>
      )}
    </div>
  );
}
