"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, ChevronDown, CircleAlert, GripVertical, StickyNote, Ticket, Trash } from "lucide-react";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import { CategoryIcon } from "@/components/map/category-icon";
import { dayColor } from "@/components/map/types";
import { Textarea } from "@/components/ui/input";
import { CATEGORY_STYLES } from "@/config/categories";
import type { PlaceSummary } from "@/features/destinations/summary";
import type { TripStop } from "@/features/itineraries/types";
import { cn } from "@/lib/utils";

interface StopCardProps {
  stop: TripStop;
  place: PlaceSummary | undefined;
  order: number;
  dayIndex: number;
  onRemove: () => void;
  onNote: (note: string) => void;
  onInstructions?: (instructions: string) => void;
  onSelect: () => void;
  onHover?: (v: boolean) => void;
  loading?: boolean;
  /** Visit length and status shown under the name, e.g. "2 h · guide". */
  meta?: ReactNode;
  conflictCount?: number;
  onComplete?: (completed: boolean) => void;
  /** Expanded details; the card shows a toggle when provided. */
  details?: ReactNode;
  expanded?: boolean;
  onToggleExpand?: () => void;
}

export function SortableStopCard({ dragDisabled, ...props }: StopCardProps & { dragDisabled?: boolean }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: props.stop.id,
    data: { type: "stop" },
    disabled: { draggable: !!dragDisabled, droppable: !!dragDisabled },
  });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn(isDragging && "opacity-30")}>
      <StopCard {...props} handleProps={{ ref: setActivatorNodeRef, ...attributes, ...listeners }} />
    </div>
  );
}

export function StopCard({
  stop,
  place,
  order,
  dayIndex,
  onRemove,
  onNote,
  onInstructions,
  onSelect,
  onHover,
  loading,
  meta,
  conflictCount = 0,
  onComplete,
  details,
  expanded,
  onToggleExpand,
  handleProps,
  overlay,
}: StopCardProps & { handleProps?: Record<string, unknown> & { ref?: (el: HTMLElement | null) => void }; overlay?: boolean }) {
  const [editing, setEditing] = useState(false);
  const name = place?.name ?? stop.placeSlug.replace(/-/g, " ");
  const done = Boolean(stop.completed);

  return (
    <div
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      className={cn(
        "group rounded-xl border bg-white/75 transition-shadow",
        conflictCount > 0 ? "border-demo/35" : "border-line",
        done && "bg-white/45",
        overlay
          ? "rotate-[0.6deg] shadow-[0_12px_30px_-8px_rgb(38_60_48/0.4)]"
          : "hover:border-line-strong hover:shadow-[0_2px_10px_-4px_rgb(38_60_48/0.2)]",
      )}
    >
      <div className="flex items-center gap-2 p-1.5 pr-2">
        <button
          type="button"
          aria-label={`Drag ${name}`}
          className="grid h-10 w-5 shrink-0 cursor-grab touch-none place-items-center rounded text-faint hover:text-pine active:cursor-grabbing"
          {...handleProps}
        >
          <GripVertical className="size-4" />
        </button>
        <span
          className="grid size-[22px] shrink-0 place-items-center rounded-full text-[11px] font-extrabold text-white"
          style={{ background: dayColor(dayIndex), opacity: done ? 0.55 : 1 }}
          data-stop-number={order}
        >
          {done ? <Check className="size-3" strokeWidth={3} aria-label="Done" /> : order}
        </span>
        <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
          <span className={cn("relative size-10 shrink-0 overflow-hidden rounded-lg bg-sage-50", details !== undefined && "max-sm:hidden")}>
            {place?.thumbUrl && <Image src={place.thumbUrl} alt="" fill unoptimized sizes="40px" className="object-cover" />}
          </span>
          <span className="min-w-0">
            {place || !loading ? (
              <span className={cn("block truncate text-[13.5px] font-bold text-ink", done && "text-muted line-through decoration-faint")}>{name}</span>
            ) : (
              <span className="block h-3.5 w-28 animate-pulse rounded bg-sage-50" aria-label="Loading place" />
            )}
            {!place && !loading && <span className="text-[11.5px] text-danger">No longer in the catalogue</span>}
            {place && (
              <span className="flex items-center gap-1 truncate text-[11.5px] text-muted">
                <CategoryIcon category={place.category} className="size-3" style={{ color: CATEGORY_STYLES[place.category].color }} />
                {place.settlementType
                  ? place.settlementType[0].toUpperCase() + place.settlementType.slice(1)
                  : CATEGORY_STYLES[place.category].label}
                {meta}
              </span>
            )}
            {(stop.reservation || conflictCount > 0) && (
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold">
                {stop.reservation && (
                  <span className={cn("flex items-center gap-0.5", stop.reservation.confirmed ? "text-[#2f6b45]" : "text-muted")}>
                    <Ticket className="size-3" /> {stop.reservation.confirmed ? "Booked" : "Booking pending"}
                    {stop.reservation.time && ` ${stop.reservation.time}`}
                  </span>
                )}
                {conflictCount > 0 && (
                  <span className="flex items-center gap-0.5 text-demo">
                    <CircleAlert className="size-3" /> {conflictCount === 1 ? "1 issue" : `${conflictCount} issues`}
                  </span>
                )}
              </span>
            )}
          </span>
        </button>
        <div className="flex shrink-0 items-center opacity-60 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-md:opacity-100">
          {onComplete && (
            <button
              type="button"
              aria-label={done ? `Mark ${name} as not done` : `Mark ${name} as done`}
              aria-pressed={done}
              onClick={() => onComplete(!done)}
              className={cn("grid size-7 place-items-center rounded-md hover:bg-sage-50 hover:text-pine", done ? "text-forest" : "text-faint")}
            >
              <Check className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            aria-label={stop.note ? "Edit note" : "Add note"}
            onClick={() => setEditing((e) => !e)}
            className={cn(
              "grid size-7 place-items-center rounded-md hover:bg-sage-50 hover:text-pine",
              stop.note ? "text-forest" : "text-faint",
            )}
          >
            <StickyNote className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={`Remove ${name}`}
            onClick={onRemove}
            className="grid size-7 place-items-center rounded-md text-faint hover:bg-danger/10 hover:text-danger"
          >
            <Trash className="size-3.5" />
          </button>
          {details !== undefined && (
            <button
              type="button"
              aria-label={expanded ? `Hide details for ${name}` : `Show details for ${name}`}
              aria-expanded={expanded}
              onClick={onToggleExpand}
              className="grid size-7 place-items-center rounded-md text-faint hover:bg-sage-50 hover:text-pine"
            >
              <ChevronDown className={cn("size-4 transition-transform", expanded && "rotate-180")} />
            </button>
          )}
        </div>
      </div>
      {expanded && details}
      {details === undefined && (stop.activities?.length || stop.aiNote) && (
        <details className="px-3 pb-2 pl-[60px] text-[12px] leading-snug text-muted">
          <summary className="cursor-pointer font-semibold text-forest">Suggested visit</summary>
          {stop.activities?.length ? (
            <ul className="mt-1 list-disc pl-4">
              {stop.activities.map((activity) => (
                <li key={activity}>{activity}</li>
              ))}
            </ul>
          ) : null}
          {stop.aiNote && <p className="mt-1.5">{stop.aiNote}</p>}
        </details>
      )}
      {details === undefined && stop.instructions && (
        <div className="px-3 pb-2 pl-[60px]">
          <Textarea
            rows={2}
            defaultValue={stop.instructions}
            placeholder="Traveller instruction — visit around sunset, keep this relaxed…"
            onBlur={(e) => onInstructions?.(e.target.value.trim())}
          />
        </div>
      )}
      {(editing || stop.note) && (
        <div className="px-3 pb-2.5 pl-[60px]">
          {editing ? (
            <Textarea
              autoFocus
              rows={2}
              defaultValue={stop.note}
              placeholder="Add a note — booking refs, ideas, timings…"
              onBlur={(e) => {
                onNote(e.target.value.trim());
                setEditing(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.target as HTMLTextAreaElement).blur();
                if (e.key === "Escape") setEditing(false);
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="w-full text-left text-[12.5px] leading-snug text-muted hover:text-ink"
            >
              {stop.note}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
