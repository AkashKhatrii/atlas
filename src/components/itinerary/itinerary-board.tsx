"use client";

import {
  closestCenter,
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type CollisionDetection,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarPlus, Ellipsis, GripVertical, StickyNote, Trash } from "lucide-react";
import { DropdownMenu as DM } from "radix-ui";
import { Fragment, useMemo, useState } from "react";
import { dayColor } from "@/components/map/types";
import { Textarea } from "@/components/ui/input";
import { usePlaceDetails } from "@/features/destinations/hooks";
import type { PlaceSummary } from "@/features/destinations/summary";
import { shownDayText } from "@/features/itineraries/day-copy";
import {
  addDay,
  addStop,
  dayDate,
  findStop,
  moveDay,
  moveStop,
  removeDayItem,
  removeStop,
  replaceStopPlace,
  setLegMode,
  setStay,
  setStopCompleted,
  setStopReservation,
  setStopTiming,
  updateDayInstructions,
  updateDayNote,
  updateStopInstructions,
  updateStopNote,
  upsertDayItem,
} from "@/features/itineraries/operations";
import { buildDayTimeline, type DayTimeline, type Section, type TimelineItem } from "@/features/itineraries/timeline";
import type { NightStay, Trip, TripDay } from "@/features/itineraries/types";
import type { LegState } from "@/features/routing/hooks";
import { haversineKm } from "@/lib/geo";
import { formatDuration, type DistanceUnit } from "@/lib/units";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toast";
import { AddPlaceInline } from "./add-place-inline";
import { LegConnector } from "./leg-connector";
import { ActivityDetails, AddDayItemMenu, CustomRow, DayBriefing, EveningRow, MealRow, Rail, SectionHeader, StayEventRow } from "./day-plan";
import { StayRow } from "./stay-row";
import { SortableStopCard, StopCard } from "./stop-card";

interface BoardProps {
  trip: Trip;
  edit: (op: (t: Trip) => Trip) => void;
  legs: LegState[];
  /** Stay per night, indexed by the day it follows. */
  stays: (NightStay | null)[];
  places: Map<string, PlaceSummary>;
  allPlaces: PlaceSummary[];
  unit: DistanceUnit;
  onSelectPlace: (slug: string) => void;
  onHoverDay: (dayIndex: number | null) => void;
  /** The day pinned on the map (clicking a day's title toggles it). */
  pinnedDay?: number | null;
  onPinDay?: (dayIndex: number | null) => void;
  onOpenLeg: (legKey: string) => void;
  confirmRemoveDay: (day: TripDay, index: number) => void;
}

const dayLabel = (iso: string | null) =>
  iso
    ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    : null;

export function ItineraryBoard({
  trip,
  edit,
  legs,
  stays,
  places,
  allPlaces,
  unit,
  onSelectPlace,
  onHoverDay,
  pinnedDay = null,
  onPinDay,
  onOpenLeg,
  confirmRemoveDay,
}: BoardProps) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const details = usePlaceDetails(trip.days.flatMap((d) => d.stops.map((s) => s.placeSlug)));
  // While dragging, a local draft shows cross-day previews; the trip is only edited on drop.
  const [draft, setDraft] = useState<TripDay[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const days = draft ?? trip.days;
  const timelines = useMemo<DayTimeline[]>(() => {
    const view = draft ? { ...trip, days: draft } : trip;
    return view.days.map((_, dayIndex) =>
      buildDayTimeline({
        trip: view,
        dayIndex,
        place: (slug) => details.get(slug)?.place ?? places.get(slug),
        legs,
        stays,
        date: dayDate(view, dayIndex),
      }),
    );
  }, [trip, draft, details, places, legs, stays]);
  const dayOptions = trip.days.map((d, i) => ({ id: d.id, label: `Day ${i + 1}${dayLabel(dayDate(trip, i)) ? ` · ${dayLabel(dayDate(trip, i))}` : ""}` }));

  const removeWithUndo = (stopId: string) => {
    const before = trip;
    const stop = trip.days.flatMap((d) => d.stops).find((s) => s.id === stopId);
    const name = stop ? (places.get(stop.placeSlug)?.name ?? "Stop") : "Stop";
    edit((t) => removeStop(t, stopId));
    toast({
      title: `Removed ${name}`,
      description: stop?.reservation?.confirmed ? "It had a confirmed booking — undo if that was a mistake." : undefined,
      action: { label: "Undo", onClick: () => edit(() => ({ ...before, updatedAt: new Date().toISOString() })) },
    });
  };
  const replaceWithUndo = (stopId: string, slug: string) => {
    const before = trip;
    edit((t) => replaceStopPlace(t, stopId, slug));
    toast({
      title: `Replaced with ${places.get(slug)?.name ?? "a nearby place"}`,
      description: "Your note and start time were kept.",
      action: { label: "Undo", onClick: () => edit(() => ({ ...before, updatedAt: new Date().toISOString() })) },
    });
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const legLabel = (l: LegState, firstOfDay: boolean) => {
    const name = places.get(l.leg.fromSlug)?.name ?? "your stay";
    if (l.leg.kind === "from-stay") return `From ${name} (stay)`;
    if (l.leg.kind === "from-arrival") return `From ${name} (arrival)`;
    return firstOfDay ? `From ${name}` : undefined;
  };

  const containerOf = (id: string, source: TripDay[]) =>
    source.find((d) => d.id === id)?.id ?? source.find((d) => d.stops.some((s) => s.id === id))?.id;

  const onDragStart = (e: DragStartEvent) => {
    setActiveId(String(e.active.id));
    if (isDayId(e.active.id)) return;
    setDraft(trip.days.map((d) => ({ ...d, stops: [...d.stops] })));
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !draft || isDayId(active.id)) return;
    const from = containerOf(String(active.id), draft);
    const to = containerOf(String(over.id), draft);
    if (!from || !to || from === to) return;
    setDraft((prev) => {
      if (!prev) return prev;
      const next = prev.map((d) => ({ ...d, stops: [...d.stops] }));
      const src = next.find((d) => d.id === from)!;
      const dst = next.find((d) => d.id === to)!;
      const idx = src.stops.findIndex((s) => s.id === active.id);
      const [moved] = src.stops.splice(idx, 1);
      const overIdx = dst.stops.findIndex((s) => s.id === over.id);
      const dragged = active.rect.current.translated;
      const below = dragged ? dragged.top + dragged.height / 2 > over.rect.top + over.rect.height / 2 : false;
      dst.stops.splice(overIdx === -1 ? dst.stops.length : overIdx + (below ? 1 : 0), 0, moved);
      return next;
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const finalDays = draft;
    setActiveId(null);
    setDraft(null);
    if (isDayId(active.id)) {
      if (over && isDayId(over.id) && over.id !== active.id)
        moveWholeDay(
          dayIdOf(active.id),
          trip.days.findIndex((d) => d.id === dayIdOf(over.id)),
        );
      return;
    }
    if (!over || !finalDays) return;
    const dayId = containerOf(String(active.id), finalDays);
    if (!dayId) return;
    const day = finalDays.find((d) => d.id === dayId)!;
    let index = day.stops.findIndex((s) => s.id === active.id);
    const overIdx = day.stops.findIndex((s) => s.id === over.id);
    if (overIdx !== -1 && overIdx !== index) index = arrayMove(day.stops, index, overIdx).findIndex((s) => s.id === active.id);
    edit((t) => moveStop(t, String(active.id), dayId, index));
  };

  const moveWholeDay = (dayId: string, toIndex: number) => {
    const before = trip;
    const from = trip.days.findIndex((d) => d.id === dayId);
    edit((t) => moveDay(t, dayId, toIndex));
    toast({
      title: `Day ${from + 1} is now day ${toIndex + 1}`,
      description: trip.startDate
        ? "Dates and routes were updated to follow the new order."
        : "Routes were updated to follow the new order.",
      action: { label: "Undo", onClick: () => edit(() => ({ ...before, updatedAt: new Date().toISOString() })) },
    });
  };

  const draggingDay = activeId !== null && isDayId(activeId);
  const draggingStop = activeId !== null && !draggingDay;
  const activeDay = draggingDay ? trip.days.find((d) => d.id === dayIdOf(activeId!)) : undefined;
  const activeStop = activeId ? days.flatMap((d) => d.stops).find((s) => s.id === activeId) : null;
  const activePos = activeId ? findStop({ ...trip, days }, activeId) : null;

  const inTrip = new Set(trip.days.flatMap((d) => d.stops.map((s) => s.placeSlug)));
  // Computed up front: day contents render inside SortableDay, which can re-render on its own during drags.
  const stopNumber = new Map(days.flatMap((d) => d.stops).map((s, i) => [s.id, i + 1]));
  function renderItem(item: TimelineItem, day: TripDay, dayIndex: number) {
    switch (item.type) {
      case "travel": {
        const leg = legs.find((l) => l.leg.key === item.legKey);
        if (!leg) return null;
        const first = item.kind === "from-stay" || item.kind === "from-arrival" || day.stops[0]?.id === item.toStopId;
        return (
          <li>
            <Rail>
              <LegConnector
                state={leg}
                unit={unit}
                label={
                  item.kind === "to-stay"
                    ? `To ${places.get(leg.leg.toSlug)?.name ?? "your stay"}`
                    : item.kind === "to-departure"
                      ? `To ${places.get(leg.leg.toSlug)?.name ?? "your departure"} (departure)`
                      : legLabel(leg, first)
                }
                onModeChange={(mode) => edit((t) => setLegMode(t, leg.leg.key, mode))}
                onOpenDetails={() => onOpenLeg(leg.leg.key)}
              />
            </Rail>
          </li>
        );
      }
      case "visit": {
        const stop = item.stop;
        const issues = timelines[dayIndex].conflicts.filter((c) => c.stopId === stop.id);
        const source = item.durationSource === "user" ? "your time" : item.durationSource === "guide" ? "guide" : "estimate";
        const parent = item.includedIn ? day.stops.find((s) => s.id === item.includedIn) : undefined;
        const status = parent
          ? `included in ${places.get(parent.placeSlug)?.name ?? "the previous visit"}`
          : item.unscheduled
            ? item.hoursStatus === "closed"
              ? "closed this day"
              : "doesn't fit its opening hours"
            : [
                item.flexible ? `flexible, about ${formatDuration(item.durationMin)}` : `${formatDuration(item.durationMin)}`,
                item.conditional ? "if your departure allows" : null,
                item.hoursStatus === "provisional" ? "hours not verified" : null,
              ]
                .filter(Boolean)
                .join(" · ");
        return (
          <li>
            <Rail start={item.unscheduled ? undefined : item.start} end={item.unscheduled || parent ? undefined : item.end} fixed={item.fixed !== null}>
              <SortableStopCard
                dragDisabled={draggingDay}
                stop={stop}
                place={places.get(stop.placeSlug)}
                loading={places.size === 0}
                order={stopNumber.get(stop.id) ?? 0}
                dayIndex={dayIndex}
                meta={
                  <span className={item.unscheduled ? "text-demo" : "text-faint"}>
                    {" "}
                    · {status}
                    {!parent && !item.unscheduled && <span className="text-[10.5px]"> ({source})</span>}
                  </span>
                }
                conflictCount={issues.length}
                onComplete={(done) => edit((t) => setStopCompleted(t, stop.id, done))}
                expanded={expanded === stop.id}
                onToggleExpand={() => setExpanded((v) => (v === stop.id ? null : stop.id))}
                details={
                  <ActivityDetails
                    stop={stop}
                    visit={item}
                    detail={details.get(stop.placeSlug)}
                    days={dayOptions}
                    dayId={day.id}
                    inTrip={inTrip}
                    conflicts={issues}
                    onTiming={(timing) => edit((t) => setStopTiming(t, stop.id, timing))}
                    onReservation={(reservation) => edit((t) => setStopReservation(t, stop.id, reservation))}
                    onMove={(toDayId) => {
                      const target = trip.days.find((d) => d.id === toDayId);
                      if (target) edit((t) => moveStop(t, stop.id, toDayId, target.stops.length));
                    }}
                    onReplace={(slug) => replaceWithUndo(stop.id, slug)}
                    onInstructions={(text) => edit((t) => updateStopInstructions(t, stop.id, text))}
                  />
                }
                onRemove={() => removeWithUndo(stop.id)}
                onNote={(note) => edit((t) => updateStopNote(t, stop.id, note))}
                onSelect={() => onSelectPlace(stop.placeSlug)}
              />
            </Rail>
          </li>
        );
      }
      case "meal":
        return (
          <li className="py-1">
            <MealRow item={item} vegetarian={timelines[dayIndex].instructions.vegetarian} onChange={(next) => edit((t) => upsertDayItem(t, day.id, next))} />
          </li>
        );
      case "custom":
        return (
          <li className="py-1">
            <CustomRow
              item={item}
              onChange={(next) => edit((t) => upsertDayItem(t, day.id, next))}
              onRemove={() => edit((t) => removeDayItem(t, day.id, item.id))}
            />
          </li>
        );
      case "evening":
        return (
          <li className="py-1">
            <EveningRow item={item} />
          </li>
        );
      default:
        return (
          <li className="py-1">
            <StayEventRow item={item} />
          </li>
        );
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setDraft(null);
      }}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) => `Picked up ${placeName(active.id)}.`,
          onDragOver: ({ active, over }) =>
            over ? `${placeName(active.id)} is over ${describe(over.id)}.` : `${placeName(active.id)} is no longer over a day.`,
          onDragEnd: ({ active, over }) => (over ? `${placeName(active.id)} dropped.` : `${placeName(active.id)} returned.`),
          onDragCancel: ({ active }) => `Moving ${placeName(active.id)} was cancelled.`,
        },
        screenReaderInstructions: {
          draggable:
            "To pick up a stop or a day, press space or enter. Use the arrow keys to move it, then press space or enter to drop it, or escape to cancel.",
        },
      }}
    >
      <SortableContext items={days.map((d) => dayDragId(d.id))} strategy={verticalListSortingStrategy}>
        <ol className="flex flex-col gap-3">
          {days.map((day, dayIndex) => {
            const iso = dayDate(trip, dayIndex);
            const travelMin = legs.filter((l) => l.leg.dayIndex === dayIndex).reduce((a, l) => a + (l.route?.durationMin ?? 0), 0);
            const hasNight = dayIndex < days.length - 1;
            const lastSlug =
              days[dayIndex - 1]?.stops.at(-1)?.placeSlug ??
              days
                .slice(0, dayIndex)
                .flatMap((d) => d.stops)
                .at(-1)?.placeSlug;
            const anchor = day.stops.at(-1)?.placeSlug ?? lastSlug;
            const suggestions = suggestionsNear(anchor, places, allPlaces, inTrip);
            return (
              <SortableDay key={day.id} dayId={day.id} disabled={draggingStop} onHover={(v) => onHoverDay(v ? dayIndex : null)}>
                {(handleProps) => (
                  <DayColumn
                    day={day}
                    dayIndex={dayIndex}
                    catalogue={allPlaces}
                    nameOf={(slug) => places.get(slug)?.name ?? allPlaces.find((place) => place.slug === slug)?.name}
                    handleProps={handleProps}
                    dropDisabled={draggingDay}
                    canDrag={trip.days.length > 1}
                    dateLabel={dayLabel(iso)}
                    travelMin={travelMin}
                    canRemove={trip.days.length > 1}
                    onRemove={() => confirmRemoveDay(day, dayIndex)}
                    pinned={pinnedDay === dayIndex}
                    onPin={onPinDay ? () => onPinDay(pinnedDay === dayIndex ? null : dayIndex) : undefined}
                    briefing={
                      timelines[dayIndex] ? (
                        <DayBriefing
                          timeline={timelines[dayIndex]}
                          onSelectStop={(stopId) => setExpanded(stopId)}
                        />
                      ) : null
                    }
                    onNote={(note) => edit((t) => updateDayNote(t, day.id, note))}
                    onInstructions={(instructions) => edit((t) => updateDayInstructions(t, day.id, instructions))}
                  >
                    <SortableContext items={day.stops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
                      <ul className="flex min-h-2 flex-col">
                        {withSections(timelines[dayIndex]?.items ?? []).map(({ item, section }) => (
                          <Fragment key={item.id}>
                            {section && <SectionHeader section={section} />}
                            {renderItem(item, day, dayIndex)}
                          </Fragment>
                        ))}
                      </ul>
                    </SortableContext>
                    <div className="mt-1.5">
                      <AddPlaceInline
                        suggestions={suggestions}
                        suggestionLabel={anchor ? `Near ${places.get(anchor)?.name ?? "your last stop"}` : "Popular places"}
                        onAdd={(slug) => edit((t) => addStop(t, slug, day.id, undefined, { userAdded: true }))}
                      />
                      <AddDayItemMenu day={day} onAdd={(item) => edit((t) => upsertDayItem(t, day.id, item))} />
                    </div>
                    {hasNight && (
                      <>
                        <StayRow
                          night={dayIndex + 1}
                          stay={stays[dayIndex] ?? null}
                          anchor={places.get(anchor ?? "")}
                          places={places}
                          allPlaces={allPlaces}
                          unit={unit}
                          onChange={(slug) => edit((t) => setStay(t, day.id, slug))}
                        />
                      </>
                    )}
                  </DayColumn>
                )}
              </SortableDay>
            );
          })}
        </ol>
      </SortableContext>

      <button
        type="button"
        onClick={() => edit((t) => addDay(t))}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong text-[13px] font-bold text-forest transition-colors hover:border-forest hover:bg-sage-50/60"
      >
        <CalendarPlus className="size-4" /> Add day {days.length + 1}
      </button>

      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" }}>
        {activeDay ? (
          <DayPreview day={activeDay} dayIndex={trip.days.indexOf(activeDay)} places={places} />
        ) : activeStop && activePos ? (
          <StopCard
            overlay
            stop={activeStop}
            place={places.get(activeStop.placeSlug)}
            order={0}
            dayIndex={activePos.dayIndex}
            onRemove={() => undefined}
            onNote={() => undefined}
            onSelect={() => undefined}
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );

  function placeName(id: string | number) {
    if (isDayId(id)) return `Day ${trip.days.findIndex((d) => d.id === dayIdOf(id)) + 1}`;
    const stop = trip.days.flatMap((d) => d.stops).find((s) => s.id === id);
    return stop ? (places.get(stop.placeSlug)?.name ?? "stop") : "stop";
  }
  function describe(id: string | number) {
    if (isDayId(id)) return `position ${trip.days.findIndex((d) => d.id === dayIdOf(id)) + 1} of ${trip.days.length} days`;
    const source = draft ?? trip.days;
    const dayIdx = source.findIndex((d) => d.id === id || d.stops.some((s) => s.id === id));
    if (dayIdx < 0) return "the itinerary";
    const pos = source[dayIdx].stops.findIndex((s) => s.id === id);
    return pos >= 0 ? `position ${pos + 1} of ${source[dayIdx].stops.length} in day ${dayIdx + 1}` : `day ${dayIdx + 1}`;
  }
}

function DayColumn({
  day,
  dayIndex,
  catalogue,
  nameOf,
  handleProps,
  dropDisabled,
  canDrag,
  dateLabel,
  travelMin,
  canRemove,
  onRemove,
  onNote,
  onInstructions,
  pinned,
  onPin,
  briefing,
  children,
}: {
  day: TripDay;
  dayIndex: number;
  catalogue: PlaceSummary[];
  nameOf: (slug: string) => string | undefined;
  handleProps: DragHandleProps;
  dropDisabled: boolean;
  canDrag: boolean;
  dateLabel: string | null;
  travelMin: number;
  canRemove: boolean;
  onRemove: () => void;
  onNote: (note: string) => void;
  onInstructions: (instructions: string) => void;
  pinned?: boolean;
  onPin?: () => void;
  briefing?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: day.id, data: { type: "day" }, disabled: dropDisabled });
  const [editingNote, setEditingNote] = useState(false);
  const heavy = travelMin > 300;

  return (
    <section
      ref={setNodeRef}
      aria-label={`Day ${dayIndex + 1}`}
      className={cn(
        "rounded-2xl border bg-paper p-2.5 transition-colors",
        isOver ? "border-forest/50 bg-sage-50/60" : pinned ? "border-forest/40 shadow-[0_0_0_1px_rgb(66_92_73/0.18)]" : "border-line",
      )}
    >
      <header className="flex items-center gap-2 px-1 pb-1.5">
        {canDrag ? (
          <button
            type="button"
            {...handleProps}
            aria-label={`Drag day ${dayIndex + 1}`}
            className="-ml-1 grid h-7 w-5 shrink-0 cursor-grab touch-none place-items-center rounded text-faint hover:text-pine active:cursor-grabbing"
          >
            <GripVertical className="size-4" />
          </button>
        ) : null}
        <span className="h-5 w-1 rounded-full" style={{ background: dayColor(dayIndex) }} aria-hidden />
        {onPin ? (
          <button
            type="button"
            onClick={onPin}
            aria-pressed={pinned}
            title={pinned ? "Show all days on the map" : "Show only this day on the map"}
            className="flex items-baseline gap-2 rounded-md text-left hover:text-forest"
          >
            <h3 className="font-display text-[19px] leading-none text-pine">Day {dayIndex + 1}</h3>
            {dateLabel && <span className="text-[12px] font-semibold text-muted">{dateLabel}</span>}
          </button>
        ) : (
          <>
            <h3 className="font-display text-[19px] leading-none text-pine">Day {dayIndex + 1}</h3>
            {dateLabel && <span className="text-[12px] font-semibold text-muted">{dateLabel}</span>}
          </>
        )}
        {travelMin > 0 && (
          <span
            className={cn("ml-auto text-[11.5px] font-semibold tabular-nums", heavy ? "text-demo" : "text-faint")}
            title={heavy ? "More than 5 hours of travel this day" : undefined}
          >
            {formatDuration(travelMin)} travel
          </span>
        )}
        <DM.Root>
          <DM.Trigger
            aria-label={`Day ${dayIndex + 1} options`}
            className={cn(
              "grid size-7 place-items-center rounded-md text-faint hover:bg-sage-50 hover:text-pine",
              travelMin <= 0 && "ml-auto",
            )}
          >
            <Ellipsis className="size-4" />
          </DM.Trigger>
          <DM.Portal>
            <DM.Content align="end" sideOffset={4} className="panel z-[60] w-44 p-1">
              <DM.Item
                onSelect={() => setEditingNote(true)}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none data-[highlighted]:bg-sage-50"
              >
                <StickyNote className="size-3.5" /> {day.note ? "Edit day note" : "Add day note"}
              </DM.Item>
              <DM.Item
                disabled={!canRemove}
                onSelect={onRemove}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-danger outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-danger/10"
              >
                <Trash className="size-3.5" /> Remove day
              </DM.Item>
            </DM.Content>
          </DM.Portal>
        </DM.Root>
      </header>
      {shownDayText(day.summary, day, catalogue, nameOf) && (
        <p className="px-1 pb-1.5 text-[12.5px] leading-snug text-ink">{shownDayText(day.summary, day, catalogue, nameOf)}</p>
      )}
      {briefing}
      {(day.aiNote || day.diningNote || day.instructions || day.stops.length > 0) && (
        <details className="mx-1 mb-2 rounded-lg bg-sage-50/70 px-2.5 py-2 text-[12px] leading-snug text-muted">
          <summary className="cursor-pointer font-semibold text-forest">Day details</summary>
          {shownDayText(day.aiNote, day, catalogue, nameOf) && <p className="mt-1.5">{shownDayText(day.aiNote, day, catalogue, nameOf)}</p>}
          {day.diningNote && <p className="mt-1.5">{day.diningNote}</p>}
          <label className="mt-2 block font-semibold text-ink">
            Your instructions
            <Textarea
              rows={2}
              defaultValue={day.instructions}
              placeholder="Have lunch nearby. Keep the evening relaxed."
              onBlur={(e) => onInstructions(e.target.value.trim())}
            />
          </label>
        </details>
      )}
      {(editingNote || day.note) && (
        <div className="px-1 pb-2">
          {editingNote ? (
            <Textarea
              autoFocus
              rows={2}
              defaultValue={day.note}
              placeholder="What's the plan for this day?"
              onBlur={(e) => {
                onNote(e.target.value.trim());
                setEditingNote(false);
              }}
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingNote(true)}
              className="w-full text-left text-[12.5px] italic leading-snug text-muted hover:text-ink"
            >
              {day.note}
            </button>
          )}
        </div>
      )}
      {day.stops.length === 0 && (
        <p className="rounded-xl border border-dashed border-line px-3 py-3 text-center text-[12px] text-faint">
          Drag a stop here, or add a place below.
        </p>
      )}
      {children}
    </section>
  );
}

/** Nearby places (not already in the day) for quick adding. Based on curated coordinates only. */
function suggestionsNear(slug: string | undefined, places: Map<string, PlaceSummary>, all: PlaceSummary[], exclude: Set<string>) {
  const anchor = slug ? places.get(slug) : undefined;
  if (!anchor)
    return all
      .filter((p) => p.kind === "destination" && !exclude.has(p.slug))
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, 5);
  return all
    .filter((p) => !exclude.has(p.slug))
    .map((p) => ({ p, d: haversineKm(anchor.coordinates, p.coordinates) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 5)
    .map((x) => x.p);
}

const DAY_PREFIX = "day:";
const dayDragId = (dayId: string) => `${DAY_PREFIX}${dayId}`;
const isDayId = (id: string | number) => String(id).startsWith(DAY_PREFIX);
const dayIdOf = (id: string | number) => String(id).slice(DAY_PREFIX.length);

/** Days are compared by centre (they're tall); stops use corners so empty days still catch drops. */
const collisionDetection: CollisionDetection = (args) => (isDayId(args.active.id) ? closestCenter(args) : closestCorners(args));

type DragHandleProps = Record<string, unknown> & { ref?: (el: HTMLElement | null) => void };

function SortableDay({
  dayId,
  disabled,
  onHover,
  children,
}: {
  dayId: string;
  disabled: boolean;
  onHover: (v: boolean) => void;
  children: (handleProps: DragHandleProps) => React.ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: dayDragId(dayId),
    data: { type: "day-sortable" },
    // While a stop is dragged, whole days must not act as drop targets.
    disabled: { draggable: false, droppable: disabled },
  });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(isDragging && "opacity-30")}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      {children({ ref: setActivatorNodeRef, ...attributes, ...listeners })}
    </li>
  );
}

function DayPreview({ day, dayIndex, places }: { day: TripDay; dayIndex: number; places: Map<string, PlaceSummary> }) {
  return (
    <div className="panel flex cursor-grabbing items-center gap-2.5 rounded-2xl px-3 py-2.5 shadow-[0_18px_40px_-14px_rgb(38_60_48/0.45)]">
      <GripVertical className="size-4 text-faint" />
      <span className="h-5 w-1 rounded-full" style={{ background: dayColor(dayIndex) }} aria-hidden />
      <span className="font-display text-[19px] leading-none text-pine">Day {dayIndex + 1}</span>
      <span className="truncate text-[12.5px] text-muted">
        {day.stops.length ? day.stops.map((s) => places.get(s.placeSlug)?.name ?? "…").join(" · ") : "No stops"}
      </span>
    </div>
  );
}

/** Pairs each row with the section header to show before it. Travel rows join the section they lead into. */
function withSections(items: TimelineItem[]): { item: TimelineItem; section: Section | null }[] {
  const display = items.map((item, i) => {
    if (item.type !== "travel") return item.section;
    const next = items.slice(i + 1).find((n) => n.type !== "travel");
    return next?.section ?? item.section;
  });
  return items.map((item, i) => ({ item, section: display[i] !== display[i - 1] ? display[i] : null }));
}
