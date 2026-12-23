"use client";

import { LoaderCircle, TriangleExclamationPoint } from "lucide-react";
import { DropdownMenu as DM } from "radix-ui";
import { MODE_LABELS, ModeIcon } from "@/components/routing/mode-icon";
import { Badge } from "@/components/ui/badge";
import { TRAVEL_MODES, type TravelMode } from "@/features/itineraries/types";
import type { LegState } from "@/features/routing/hooks";
import type { RouteResult } from "@/features/routing/types";
import { TRANSPORT_MODE_LABEL } from "@/features/transport/types";
import { formatDistance, formatDuration, type DistanceUnit } from "@/lib/units";
import { cn } from "@/lib/utils";

export const ESTIMATE_NOTE = "ATLAS estimate from typical speeds, station access and changes. Not a timetable: check schedules before you travel.";

/** On-board minutes, when they differ meaningfully from the door-to-door time. */
export function onBoard(route: Pick<RouteResult, "journey" | "durationMin">): number | null {
  const j = route.journey;
  if (!j || !j.segments.length || j.onboardMin <= 0 || j.mode === "walk") return null;
  return route.durationMin - j.onboardMin >= 10 ? j.onboardMin : null;
}

export function LegConnector({
  state,
  unit,
  onModeChange,
  onOpenDetails,
  label,
  compact,
}: {
  state: LegState | undefined;
  unit: DistanceUnit;
  onModeChange: (mode: TravelMode) => void;
  onOpenDetails: () => void;
  /** Shown before the times, e.g. "From Interlaken (stay)". */
  label?: string;
  compact?: boolean;
}) {
  if (!state) return null;
  const { route, isLoading, error, leg } = state;
  const long = route && (route.durationMin > 240 || route.distanceKm > 200);

  return (
    <div className={cn("relative flex items-center gap-2 pl-[22px]", compact ? "py-1" : "py-1.5")}>
      <span aria-hidden className="absolute bottom-0 left-[30px] top-0 border-l-2 border-dotted border-line-strong" />
      <DM.Root>
        <DM.Trigger
          aria-label={`Travel mode: ${MODE_LABELS[leg.mode]}. Change mode`}
          className="relative z-[1] grid size-[18px] place-items-center rounded-full border border-line-strong bg-paper text-forest hover:border-forest hover:bg-white"
        >
          <ModeIcon mode={route?.mode ?? leg.mode} className="size-2.5" strokeWidth={2.5} />
        </DM.Trigger>
        <DM.Portal>
          <DM.Content align="start" sideOffset={4} className="panel z-[60] w-48 p-1">
            <DM.Label className="px-2 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-faint">Travel by</DM.Label>
            {TRAVEL_MODES.map((m) => (
              <DM.Item
                key={m}
                onSelect={() => onModeChange(m)}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none data-[highlighted]:bg-sage-50",
                  m === leg.mode && "font-bold text-pine",
                )}
              >
                <ModeIcon mode={m} className="size-3.5" /> {MODE_LABELS[m]}
              </DM.Item>
            ))}
          </DM.Content>
        </DM.Portal>
      </DM.Root>

      <button
        type="button"
        onClick={onOpenDetails}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-0.5 text-left text-[12px] text-muted hover:bg-sage-50/70 hover:text-pine"
      >
        {label && <span className="truncate font-semibold text-ink/70">{label}</span>}
        {isLoading && (
          <span className="flex items-center gap-1">
            <LoaderCircle className="size-3 animate-spin" /> Routing…
          </span>
        )}
        {error && !isLoading && <span className="text-danger">Route unavailable</span>}
        {route && (
          <>
            <span className="font-semibold tabular-nums text-ink/80" title="Door to door, including getting to and from stations and changes">
              {formatDuration(route.durationMin)}
            </span>
            {onBoard(route) !== null && (
              <span className="truncate tabular-nums">
                {TRANSPORT_MODE_LABEL[route.journey!.mode]} · {formatDuration(onBoard(route)!)} on board
              </span>
            )}
            <span className="tabular-nums">{formatDistance(route.distanceKm, unit)}</span>
            {route.transfers !== undefined && route.transfers > 0 && (
              <span>
                {route.transfers} change{route.transfers > 1 ? "s" : ""}
              </span>
            )}
            {long && <TriangleExclamationPoint className="size-3 text-demo" aria-label="Long travel leg" />}
            <Badge tone={route.verification === "live" ? "live" : "demo"} className="ml-auto" title={route.verification === "live" ? undefined : ESTIMATE_NOTE}>
              {route.verification === "live" ? (route.scheduleBasis === "reference-date" ? "Timetable*" : "Live") : "Estimate"}
            </Badge>
          </>
        )}
      </button>
    </div>
  );
}
