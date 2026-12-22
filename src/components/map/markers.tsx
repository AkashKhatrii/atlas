"use client";

import { BedDouble } from "lucide-react";
import { VehicleIcon } from "@/components/routing/mode-icon";
import { CATEGORY_STYLES } from "@/config/categories";
import { VEHICLE_LABELS, type Vehicle } from "@/features/routing/vehicle";
import { formatDuration } from "@/lib/units";
import { cn } from "@/lib/utils";
import type { Category, SettlementType } from "@/types/domain";
import { CategoryIcon } from "./category-icon";
import { dayColor } from "./types";

export function PlaceMarker({
  name,
  kind,
  category,
  settlementType,
  selected,
  hovered,
  inTrip,
  showLabel,
  onClick,
  onHover,
}: {
  name: string;
  kind: "destination" | "attraction";
  category: Category;
  settlementType?: SettlementType;
  selected: boolean;
  hovered: boolean;
  inTrip: boolean;
  showLabel: boolean;
  onClick: () => void;
  onHover: (v: boolean) => void;
}) {
  const color = CATEGORY_STYLES[category].color;
  const isDest = kind === "destination";
  const emphasised = selected || hovered;
  return (
    <button
      type="button"
      aria-label={`${name}, ${CATEGORY_STYLES[category].label}`}
      aria-pressed={selected}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onFocus={() => onHover(true)}
      onBlur={() => onHover(false)}
      className="group relative flex items-center outline-none"
      style={{ zIndex: selected ? 30 : hovered ? 20 : isDest ? 10 : 5 }}
    >
      <span className="relative grid place-items-center">
        {selected && <span className="marker-pulse absolute inset-0 rounded-full" style={{ background: color }} />}
        <span
          className={cn(
            "relative grid place-items-center rounded-full border-2 transition-transform duration-200 ease-out",
            isDest ? "size-[26px]" : "size-[22px]",
            emphasised ? "scale-[1.18]" : "group-hover:scale-110",
          )}
          style={{
            background: isDest || selected ? color : "var(--marker-bg)",
            borderColor: isDest || selected ? "var(--marker-bg)" : color,
            color: isDest || selected ? "var(--marker-bg)" : color,
            boxShadow: "0 1px 2px rgb(38 60 48 / .25), 0 3px 8px -2px rgb(38 60 48 / .3)",
          }}
        >
          <CategoryIcon
            category={category}
            settlementType={settlementType}
            className={isDest ? "size-[13px]" : "size-[11px]"}
            strokeWidth={2.2}
          />
        </span>
        {inTrip && <span className="absolute -right-1 -top-1 size-2.5 rounded-full border-[1.5px] border-[var(--marker-bg)] bg-sand" />}
      </span>
      <span
        className={cn(
          "pointer-events-none absolute left-full ml-1.5 whitespace-nowrap text-[12px] font-bold tracking-[0.01em] text-pine transition-opacity duration-200",
          isDest ? "text-[12.5px]" : "font-semibold text-ink/85",
          showLabel || emphasised ? "opacity-100" : "opacity-0",
        )}
        style={{ textShadow: "0 0 3px var(--color-paper), 0 0 3px var(--color-paper), 0 0 2px var(--color-paper)" }}
      >
        {name}
      </span>
    </button>
  );
}

export function ClusterMarker({ count, onClick }: { count: number; onClick: () => void }) {
  const size = count < 5 ? 34 : count < 15 ? 40 : 48;
  return (
    <button
      type="button"
      aria-label={`${count} places — zoom in`}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="grid place-items-center rounded-full border-2 border-[var(--marker-bg)] bg-pine/90 text-[12.5px] font-bold text-paper shadow-[0_2px_10px_-2px_rgb(38_60_48/0.45)] ring-4 ring-pine/15 transition-transform hover:scale-105"
      style={{ width: size, height: size }}
    >
      {count}
    </button>
  );
}

/** A map pin in the day's colour showing what the place is, with its stop number. */
export function StopMarker({
  order,
  dayIndex,
  name,
  category,
  settlementType,
  active,
  dim = false,
  onClick,
}: {
  order: number;
  dayIndex: number;
  name: string;
  category: Category;
  settlementType?: SettlementType;
  active: boolean;
  dim?: boolean;
  onClick: () => void;
}) {
  const color = dayColor(dayIndex);
  return (
    <button
      type="button"
      aria-label={`Stop ${order}: ${name}`}
      title={name}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "relative block h-[39px] w-8 origin-bottom transition-[transform,opacity] duration-200",
        active ? "scale-[1.2]" : "hover:scale-110",
        dim && "opacity-35",
      )}
      style={{ filter: "drop-shadow(0 2px 3px rgb(38 60 48 / .4))" }}
    >
      <svg viewBox="0 0 32 39" className="absolute inset-0 size-full" aria-hidden>
        <path d="M16 38C13.6 32.6 3 26.2 3 15.6a13 13 0 0 1 26 0C29 26.2 18.4 32.6 16 38Z" fill={color} stroke="var(--marker-bg)" strokeWidth="2" />
      </svg>
      <span className="absolute left-1/2 top-[15.6px] grid -translate-x-1/2 -translate-y-1/2 place-items-center text-[var(--marker-bg)]">
        <CategoryIcon category={category} settlementType={settlementType} className="size-[15px]" strokeWidth={2.2} />
      </span>
      <span
        data-stop-number={order}
        className="absolute -right-2 -top-1.5 grid h-[17px] min-w-[17px] place-items-center rounded-full border-[1.5px] bg-[var(--marker-bg)] px-1 text-[10px] font-extrabold leading-none tabular-nums"
        style={{ borderColor: color, color }}
      >
        {order}
      </span>
    </button>
  );
}

/** Compacts night numbers: [3, 4, 5] → "3–5", [2, 6] → "2, 6". */
function nightRange(nights: number[]) {
  const runs: string[] = [];
  for (let i = 0; i < nights.length; i++) {
    let j = i;
    while (j + 1 < nights.length && nights[j + 1] === nights[j] + 1) j++;
    runs.push(j > i ? `${nights[i]}–${nights[j]}` : `${nights[i]}`);
    i = j;
  }
  return runs.join(", ");
}

/** Where the travellers sleep: a bed badge with the night numbers, dashed while it's only ATLAS's suggestion. */
export function StayMarker({ name, nights, chosen }: { name: string; nights: number[]; chosen: boolean }) {
  const range = nightRange(nights);
  return (
    <span
      role="img"
      aria-label={`${chosen ? "Stay" : "Suggested stay"} in ${name}, night${nights.length > 1 ? "s" : ""} ${range}`}
      title={`${chosen ? "Staying" : "Suggested stay"} in ${name} · night${nights.length > 1 ? "s" : ""} ${range}`}
      className={cn(
        "pointer-events-auto flex h-5 items-center gap-1 rounded-full border-[1.5px] px-1.5 text-[10px] font-extrabold leading-none tabular-nums shadow-[0_1px_4px_-1px_rgb(38_60_48/0.4)]",
        chosen ? "border-[var(--marker-bg)] bg-pine text-paper" : "border-dashed border-pine bg-[var(--marker-bg)] text-pine",
      )}
    >
      <BedDouble className="size-3" aria-hidden strokeWidth={2.4} />
      {range}
    </span>
  );
}

/** Travel time and vehicle for one leg, placed halfway along its route. */
export function LegLabel({
  vehicle,
  durationMin,
  estimate,
  color,
  hidden,
  dim,
  solid,
  onClick,
}: {
  vehicle: Vehicle;
  durationMin: number;
  estimate: boolean;
  color: string;
  hidden: boolean;
  dim: boolean;
  /** Filled with the day colour (cartoon map) rather than outlined. */
  solid?: boolean;
  onClick?: () => void;
}) {
  const time = `${estimate ? "~" : ""}${formatDuration(durationMin)}`;
  const label = `${VEHICLE_LABELS[vehicle]}, ${estimate ? "about " : ""}${formatDuration(durationMin)}${estimate ? " (estimate)" : ""}`;
  return (
    <button
      type="button"
      aria-label={onClick ? `${label}. Show route details` : label}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
      disabled={!onClick}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      className={cn(
        "flex items-center gap-1 whitespace-nowrap rounded-full border-[1.5px] py-[3px] pl-1.5 pr-2 text-[11px] font-bold leading-none shadow-[0_1px_4px_-1px_rgb(38_60_48/0.35)] transition-[opacity,transform] duration-200 enabled:hover:scale-105 disabled:cursor-default",
        solid ? "border-2 py-1 pl-2 pr-2.5 text-[12px] text-white" : "bg-[var(--marker-bg)]/95 text-ink",
        estimate && "border-dashed",
        hidden ? "pointer-events-none opacity-0" : dim ? "opacity-40" : "opacity-100",
      )}
      style={solid ? { background: color, borderColor: "#FFFFFF" } : { borderColor: color }}
    >
      <VehicleIcon vehicle={vehicle} className="size-3.5" style={{ color: solid ? "#FFFFFF" : color }} strokeWidth={2.2} />
      <span className="tabular-nums">{time}</span>
    </button>
  );
}

/** Explains the three line styles; only the ones on the map are listed. */
export function RouteLegend({ kinds }: { kinds: { live: boolean; estimate: boolean; connector: boolean } }) {
  const items = [
    kinds.live && { key: "live", label: "Timetable route", dash: undefined, cap: "butt" as const },
    kinds.estimate && { key: "estimate", label: "Estimate, no live route", dash: "5 4", cap: "butt" as const },
    kinds.connector && { key: "connector", label: "Station to stop", dash: "0 5", cap: "round" as const },
  ].filter(Boolean) as { key: string; label: string; dash?: string; cap: "butt" | "round" }[];
  if (items.length < 2 && kinds.live) return null;
  return (
    <ul
      aria-label="Route line styles"
      className="floating pointer-events-none absolute bottom-9 left-3 z-10 flex flex-col gap-1 rounded-[11px] px-2.5 py-2 text-[11px] font-semibold text-ink/80 max-md:bottom-[150px]"
    >
      {items.map((i) => (
        <li key={i.key} className="flex items-center gap-2">
          <svg width="22" height="6" aria-hidden className="text-pine">
            <line x1="2" y1="3" x2="20" y2="3" stroke="currentColor" strokeWidth="3" strokeDasharray={i.dash} strokeLinecap={i.cap} />
          </svg>
          {i.label}
        </li>
      ))}
    </ul>
  );
}
