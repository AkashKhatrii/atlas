"use client";

import {
  ArrowLeft,
  BedDouble,
  Check,
  CloudOff,
  ListChecks,
  LoaderCircle,
  Map as MapIcon,
  MapPin,
  Maximize,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BudgetPanel } from "@/components/budget/budget-panel";
import { DestinationPanel } from "@/components/destinations/destination-panel";
import { AtlasMapLazy } from "@/components/map/atlas-map-lazy";
import { MapModeSwitch } from "@/components/map/map-mode-switch";
import { MODE_LABELS, ModeIcon } from "@/components/routing/mode-icon";
import { RoutesPanel } from "@/components/routing/routes-panel";
import { ShareMenu } from "./share-menu";
import { StayPlanDialog } from "./stay-plan-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Tooltip } from "@/components/ui/tooltip";
import { useTripBudget } from "@/features/budget/hooks";
import { usePlaceIndex, usePlaces } from "@/features/destinations/hooks";
import { useSaveStatus, useTrip, useTripEditor } from "@/features/itineraries/hooks";
import { removeDay, roomsFor, setRooms, tripSlugs, updateTrip, updateTripInstructions } from "@/features/itineraries/operations";
import { TRAVEL_MODES, type TravelMode, type Trip, type TripDay } from "@/features/itineraries/types";
import { useTripMapData } from "@/features/itineraries/use-trip-map-data";
import { useTripRoutes } from "@/features/routing/hooks";
import { useIsDesktop } from "@/hooks/use-media-query";
import { boundsOf } from "@/lib/geo";
import { atlasMapMode } from "@/lib/maps/style";
import { formatMoney } from "@/lib/money";
import { formatDistance, formatDuration } from "@/lib/units";
import { cn } from "@/lib/utils";
import { useExploreStore, type MapFocus } from "@/stores/explore";
import { usePreferences } from "@/stores/preferences";
import { ItineraryBoard } from "./itinerary-board";
import { TripPlayback } from "./trip-playback";

type Tab = "plan" | "routes" | "budget" | "map";

export function TripPlanner({ tripId }: { tripId: string }) {
  const desktop = useIsDesktop();
  const { data: trip, isLoading, isError, error } = useTrip(tripId);
  const edit = useTripEditor(tripId);
  const { data: allPlaces = [] } = usePlaces();
  const places = usePlaceIndex(trip ? tripSlugs(trip) : []);
  const { legs, stays, routeMap, totals, isRouting } = useTripRoutes(trip, places);
  const overlay = useTripMapData(trip, legs, places, stays);
  const { budget, isLoading: budgetLoading } = useTripBudget(trip, routeMap, stays);
  const prefs = usePreferences();
  const { mapMode, terrain3d, setAssistantOpen } = useExploreStore();

  const [tab, setTab] = useState<Tab>("plan");
  const [selected, setSelected] = useState<string | null>(null);
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const [pinnedDay, setPinnedDay] = useState<number | null>(null);
  const activeDay = hoverDay ?? pinnedDay;
  const [openLeg, setOpenLeg] = useState<string | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [stayPlanOpen, setStayPlanOpen] = useState(false);
  const [playbackOpen, setPlaybackOpen] = useState(false);
  const [pendingDayRemoval, setPendingDayRemoval] = useState<{ day: TripDay; index: number } | null>(null);
  const focusKey = useRef(0);

  // Mark this trip as the one "Add to trip" targets elsewhere in the app.
  useEffect(() => {
    if (trip && prefs.activeTripId !== trip.id) prefs.set({ activeTripId: trip.id });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the trip changes
  }, [trip?.id]);

  // Fit the map to the itinerary when the set of places changes (not on reorder).
  const fitTrip = () => {
    const b = boundsOf(overlay.stops.map((s) => s.coordinates));
    if (b) setFocus({ kind: "bounds", bounds: b, maxZoom: 10, key: ++focusKey.current });
  };
  const placeSetKey = [...new Set(overlay.stops.map((s) => s.slug))].sort().join(",");
  useEffect(() => {
    if (placeSetKey) fitTrip();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refit only when the set of places changes
  }, [placeSetKey]);

  const focusPlace = (slug: string) => {
    setSelected(slug);
    const p = places.get(slug);
    if (p)
      setFocus({
        kind: "point",
        center: [p.coordinates.lng, p.coordinates.lat],
        zoom: p.kind === "attraction" ? 11.5 : 10.5,
        key: ++focusKey.current,
      });
    if (!desktop) setTab("map");
  };

  const pinDay = (dayIndex: number | null) => {
    setPinnedDay(dayIndex);
    const coords = dayIndex === null ? overlay.stops.map((s) => s.coordinates) : overlay.stops.filter((s) => s.dayIndex === dayIndex).map((s) => s.coordinates);
    const b = boundsOf(coords);
    if (b) setFocus({ kind: "bounds", bounds: b, maxZoom: 11, key: ++focusKey.current });
  };

  const openLegOnMap = (key: string) => {
    setOpenLeg(key);
    setTab("routes");
  };

  // Other places are hidden by default so the itinerary reads clearly.
  const [showOthers, setShowOthers] = useState(false);
  const mapPlaces = useMemo(
    () => (showOthers ? allPlaces : allPlaces.filter((p) => p.slug === selected)),
    [allPlaces, showOthers, selected],
  );

  if (isLoading) {
    return (
      <div className="grid h-full place-items-center text-muted">
        <LoaderCircle className="size-5 animate-spin" aria-label="Loading trip" />
      </div>
    );
  }
  if (isError || !trip) {
    return (
      <div className="grid h-full place-items-center p-6 text-center">
        <div>
          <p className="font-display text-3xl text-pine">Trip not found</p>
          <p className="mt-2 text-[13px] text-muted">
            {error ? (error as Error).message : "It may have been deleted, or it belongs to another account."}
          </p>
          <Button asChild className="mt-5">
            <Link href="/trips">Back to My Trips</Link>
          </Button>
        </div>
      </div>
    );
  }

  const stopCount = trip.days.reduce((n, d) => n + d.stops.length, 0);
  const showPlanner = desktop || tab !== "map";
  const showMap = desktop || tab === "map";

  return (
    <div className="flex h-full w-full flex-col md:flex-row">
      {showPlanner && (
        <section
          aria-label="Itinerary planner"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain border-line bg-paper scroll-thin md:w-[460px] md:flex-none md:border-r"
        >
          <PlannerHeader trip={trip} edit={edit} actions={<ShareMenu trip={trip} places={places} stays={stays} />} />

          <div className="grid grid-cols-4 gap-1 border-b border-line px-4 pb-3 text-center">
            <Metric label="Days" value={String(trip.days.length)} />
            <Metric label="Stops" value={String(stopCount)} />
            <Metric
              label="Travel"
              value={isRouting && !totals.durationMin ? "…" : formatDuration(totals.durationMin)}
              hint={formatDistance(totals.distanceKm, prefs.distanceUnit)}
            />
            <Metric
              label="Est. cost"
              value={
                budget
                  ? budget.incomplete && budget.total === 0
                    ? "Unknown"
                    : formatMoney(budget.perPerson, budget.currency, { approx: budget.estimatedTotal > 0 })
                  : "—"
              }
              hint={
                budget && budget.nights > 0 && budget.categories.accommodation.planned === 0
                  ? "excl. hotels & food"
                  : budget?.incomplete
                    ? "partial"
                    : "per person"
              }
            />
          </div>

          {(trip.planningMode === "ai" || trip.aiPlan) && <AiPlanBanner trip={trip} />}
          {trip.notes && <TripNotes text={trip.notes} />}
          <TripInstructions value={trip.instructions} onChange={(text) => edit((t) => updateTripInstructions(t, text))} />

          <div className="sticky top-0 z-20 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-line bg-paper px-4 py-2.5">
            <Segmented<Tab>
              label="Planner view"
              size="sm"
              value={tab === "map" ? "plan" : tab}
              onChange={setTab}
              options={[
                { value: "plan", label: "Itinerary" },
                { value: "routes", label: "Routes" },
                {
                  value: "budget",
                  label: (
                    <>
                      <Wallet /> Budget
                    </>
                  ),
                },
              ]}
            />
            {trip.days.length > 1 && (
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setStayPlanOpen(true)}>
                <BedDouble /> Plan stays
              </Button>
            )}
            {overlay.stops.length > 0 && (
              <Button size="sm" variant="secondary" className={trip.days.length > 1 ? undefined : "ml-auto"} onClick={() => setPlaybackOpen(true)}>
                <Play /> Play trip
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className={trip.days.length > 1 || overlay.stops.length > 0 ? undefined : "ml-auto"}
              onClick={() => setAssistantOpen(true)}
            >
              <Sparkles /> Ask
            </Button>
          </div>

          <div className="px-4 pb-24 pt-3 md:pb-6">
            {tab === "plan" || tab === "map" ? (
              <ItineraryBoard
                trip={trip}
                edit={edit}
                legs={legs}
                stays={stays}
                places={places}
                allPlaces={allPlaces}
                unit={prefs.distanceUnit}
                onSelectPlace={focusPlace}
                onHoverDay={setHoverDay}
                pinnedDay={pinnedDay}
                onPinDay={pinDay}
                onOpenLeg={openLegOnMap}
                confirmRemoveDay={(day, index) => {
                  if (day.stops.length === 0) edit((t) => removeDay(t, day.id));
                  else setPendingDayRemoval({ day, index });
                }}
              />
            ) : tab === "routes" ? (
              <RoutesPanel trip={trip} legs={legs} places={places} openLeg={openLeg} onOpenLeg={setOpenLeg} edit={edit} totals={totals} />
            ) : (
              <BudgetPanel trip={trip} budget={budget} isLoading={budgetLoading} edit={edit} />
            )}
          </div>
        </section>
      )}

      {showMap && (
        <section aria-label="Trip map" className="relative min-h-0 flex-1">
          <AtlasMapLazy
            places={mapPlaces}
            selectedSlug={selected}
            tripSlugs={overlay.slugs}
            onSelectPlace={setSelected}
            mode={atlasMapMode(mapMode, false)}
            terrain3d={terrain3d}
            focus={focus}
            stops={overlay.stops}
            stays={overlay.stays}
            routes={overlay.routes}
            onOpenRoute={openLegOnMap}
            routeLegend
            activeDay={activeDay}
            padding={
              desktop ? { top: 100, right: selected ? 480 : 90, bottom: 80, left: 90 } : { top: 110, right: 40, bottom: 140, left: 40 }
            }
          />
          <div className="absolute left-3 top-3 z-10 flex gap-2 md:left-4 md:top-4">
            <MapModeSwitch allowGlobe={false} />
            {overlay.stops.length > 0 && (
              <Button variant="secondary" size="sm" className="floating h-10 border-0" onClick={fitTrip}>
                <Maximize className="size-4" /> Fit trip
              </Button>
            )}
            {overlay.stops.length > 0 && (
              <Button variant="secondary" size="sm" className="floating h-10 border-0" onClick={() => setPlaybackOpen(true)}>
                <Play className="size-4" /> Play trip
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              aria-pressed={showOthers}
              className={cn("floating h-10 border-0", showOthers && "bg-pine text-paper hover:bg-forest")}
              onClick={() => setShowOthers((v) => !v)}
            >
              <MapPin className="size-4" /> {showOthers ? "Hide other places" : "Show other places"}
            </Button>
          </div>
          <DestinationPanel slug={selected} onClose={() => setSelected(null)} onSelectRelated={(p) => focusPlace(p.slug)} />
        </section>
      )}

      {playbackOpen && (
        <TripPlayback title={trip.name} stops={overlay.stops} routes={overlay.routes} onClose={() => setPlaybackOpen(false)} />
      )}

      {!desktop && (
        <button
          type="button"
          onClick={() => setTab(tab === "map" ? "plan" : "map")}
          className="floating fixed bottom-[72px] left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2.5 text-[13px] font-bold text-pine"
        >
          {tab === "map" ? (
            "Show itinerary"
          ) : (
            <>
              <MapIcon className="size-4" /> Show map
            </>
          )}
        </button>
      )}

      <StayPlanDialog trip={trip} open={stayPlanOpen} onOpenChange={setStayPlanOpen} edit={edit} />

      <Dialog open={Boolean(pendingDayRemoval)} onOpenChange={(o) => !o && setPendingDayRemoval(null)}>
        {pendingDayRemoval && (
          <DialogContent
            title={`Remove day ${pendingDayRemoval.index + 1}?`}
            description={`It has ${pendingDayRemoval.day.stops.length} stop${pendingDayRemoval.day.stops.length > 1 ? "s" : ""}. You can keep them by moving them to the previous day.`}
          >
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={() => setPendingDayRemoval(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  edit((t) => removeDay(t, pendingDayRemoval.day.id, { dropStops: true }));
                  setPendingDayRemoval(null);
                }}
              >
                Remove with stops
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  edit((t) => removeDay(t, pendingDayRemoval.day.id));
                  setPendingDayRemoval(null);
                }}
              >
                Keep stops
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-[0.13em] text-faint">{label}</p>
      <p className="truncate text-[15px] font-bold tabular-nums text-pine">{value}</p>
      {hint && <p className="truncate text-[10.5px] text-faint">{hint}</p>}
    </div>
  );
}

function PlannerHeader({
  trip,
  edit,
  actions,
}: {
  trip: NonNullable<ReturnType<typeof useTrip>["data"]>;
  edit: ReturnType<typeof useTripEditor>;
  actions?: ReactNode;
}) {
  const status = useSaveStatus((s) => s.status[trip.id] ?? "idle");
  const [name, setName] = useState(trip.name);
  const [savedName, setSavedName] = useState(trip.name);
  if (trip.name !== savedName) {
    setSavedName(trip.name);
    setName(trip.name);
  }

  return (
    <header className="px-4 pb-3 pt-4">
      <div className="flex items-center gap-2 text-[12px]">
        <Link href="/trips" className="inline-flex items-center gap-1 font-semibold text-muted hover:text-pine">
          <ArrowLeft className="size-3.5" /> My Trips
        </Link>
        <span className="ml-auto inline-flex items-center gap-1 text-faint" aria-live="polite">
          {status === "saving" && (
            <>
              <LoaderCircle className="size-3 animate-spin" /> Saving…
            </>
          )}
          {status === "saved" && (
            <>
              <Check className="size-3 text-forest" /> Saved
            </>
          )}
          {status === "error" && (
            <span className="inline-flex items-center gap-1 text-danger">
              <CloudOff className="size-3" /> Not saved
            </span>
          )}
        </span>
        {actions}
      </div>
      <input
        aria-label="Trip name"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() && name.trim() !== trip.name && edit((t) => updateTrip(t, { name: name.trim() }))}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="mt-1.5 w-full rounded-md bg-transparent font-display text-[32px] leading-tight text-pine outline-none hover:bg-sage-50/50 focus:bg-white focus:ring-2 focus:ring-sage/40"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Input
          type="date"
          aria-label="Start date"
          value={trip.startDate ?? ""}
          onChange={(e) => edit((t) => updateTrip(t, { startDate: e.target.value || null }))}
          className="h-8 w-[150px] text-[12.5px]"
        />
        <div className="flex h-8 items-center rounded-[10px] border border-line-strong bg-white/80" role="group" aria-label="Travellers">
          <button
            type="button"
            aria-label="Fewer travellers"
            disabled={trip.travelers <= 1}
            onClick={() => edit((t) => updateTrip(t, { travelers: t.travelers - 1 }))}
            className="grid h-full w-7 place-items-center text-muted hover:text-pine disabled:opacity-30"
          >
            <Minus className="size-3" />
          </button>
          <span className="min-w-[78px] text-center text-[12.5px] font-semibold tabular-nums">
            {trip.travelers} traveller{trip.travelers > 1 ? "s" : ""}
          </span>
          <button
            type="button"
            aria-label="More travellers"
            disabled={trip.travelers >= 20}
            onClick={() => edit((t) => updateTrip(t, { travelers: t.travelers + 1 }))}
            className="grid h-full w-7 place-items-center text-muted hover:text-pine disabled:opacity-30"
          >
            <Plus className="size-3" />
          </button>
        </div>
        <RoomsStepper trip={trip} onChange={(rooms) => edit((t) => setRooms(t, rooms))} />
        <div className="relative">
          <ModeIcon
            mode={trip.defaultMode}
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-forest"
          />
          <Select
            aria-label="Default travel mode"
            value={trip.defaultMode}
            onChange={(e) => edit((t) => updateTrip(t, { defaultMode: e.target.value as TravelMode }))}
            className={cn("h-8 w-auto pl-7 text-[12.5px]")}
          >
            {TRAVEL_MODES.map((m) => (
              <option key={m} value={m}>
                {MODE_LABELS[m]}
              </option>
            ))}
          </Select>
        </div>
      </div>
    </header>
  );
}

function RoomsStepper({ trip, onChange }: { trip: Trip; onChange: (rooms: number | null) => void }) {
  const rooms = roomsFor(trip);
  const auto = trip.rooms === undefined;
  return (
    <Tooltip
      content={
        auto
          ? "Hotel rooms per night. ATLAS assumes one room per two travellers until you set it."
          : "Hotel rooms per night, used for the lodging budget."
      }
    >
      <div className="flex h-8 items-center rounded-[10px] border border-line-strong bg-white/80" role="group" aria-label="Hotel rooms">
        <button
          type="button"
          aria-label="Fewer rooms"
          disabled={rooms <= 1}
          onClick={() => onChange(rooms - 1)}
          className="grid h-full w-7 place-items-center text-muted hover:text-pine disabled:opacity-30"
        >
          <Minus className="size-3" />
        </button>
        <span className="flex min-w-[64px] items-center justify-center gap-1 text-center text-[12.5px] font-semibold tabular-nums">
          <BedDouble className="size-3.5 text-forest" aria-hidden />
          {rooms} room{rooms > 1 ? "s" : ""}
          {auto && <span className="text-[10.5px] font-medium text-faint">auto</span>}
        </span>
        <button
          type="button"
          aria-label="More rooms"
          disabled={rooms >= trip.travelers}
          onClick={() => onChange(rooms + 1)}
          className="grid h-full w-7 place-items-center text-muted hover:text-pine disabled:opacity-30"
        >
          <Plus className="size-3" />
        </button>
        {!auto && (
          <button
            type="button"
            aria-label="Use one room per two travellers"
            onClick={() => onChange(null)}
            className="grid h-full w-6 place-items-center border-l border-line text-faint hover:text-pine"
          >
            <RotateCcw className="size-3" />
          </button>
        )}
      </div>
    </Tooltip>
  );
}

/** Trip-wide instructions the schedule and the assistant follow, e.g. "Nothing before 10 AM". */
function TripInstructions({ value, onChange }: { value: string | undefined; onChange: (text: string) => void }) {
  return (
    <details className="group border-b border-line px-4 py-2" open={Boolean(value)}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[12px] font-bold text-forest">
        <ListChecks className="size-3.5 shrink-0" /> <span className="shrink-0 whitespace-nowrap">Trip instructions</span>
        {value ? <span className="truncate font-normal text-muted">· {value.split("\n")[0]}</span> : <span className="font-normal text-faint">· none yet</span>}
      </summary>
      <Textarea
        rows={2}
        key={value ?? ""}
        defaultValue={value}
        aria-label="Trip instructions"
        placeholder="Don't schedule anything before 10 AM. Prefer vegetarian restaurants. Avoid religious sites."
        onBlur={(e) => e.target.value.trim() !== (value ?? "") && onChange(e.target.value)}
        className="mt-1.5 text-[12.5px]"
      />
      <p className="mt-1 text-[11px] text-faint">ATLAS schedules every day around these, and the assistant follows them.</p>
    </details>
  );
}

/** The plan's summary can run long; show two lines until the traveller asks for more. */
function AiPlanBanner({ trip }: { trip: Trip }) {
  const [open, setOpen] = useState(false);
  const meta = trip.aiPlan;
  const hasDetails = Boolean(meta?.tradeOffs?.length || meta?.sources?.length);
  return (
    <div className="border-b border-line bg-sage-50/40 px-4 py-2.5 text-[12px]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-forest">
          <Sparkles className="size-3.5" /> AI-planned
          {meta?.engine && <span className="font-normal text-muted">· {meta.engine}</span>}
        </span>
        {hasDetails && (
          <button type="button" onClick={() => setOpen((o) => !o)} className="text-[11.5px] font-semibold text-forest hover:text-pine">
            {open ? "Hide notes" : "Rationale & sources"}
          </button>
        )}
      </div>
      {meta?.summary && <p className="mt-1 leading-relaxed text-ink/85">{meta.summary}</p>}
      {open && meta && (
        <div className="mt-2.5 flex flex-col gap-2 border-t border-line pt-2 text-[11.5px] text-muted">
          {meta.tradeOffs && meta.tradeOffs.length > 0 && (
            <div>
              <p className="font-semibold text-ink/80">Trade-offs & notes</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {meta.tradeOffs.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}
          {meta.sources && meta.sources.length > 0 && (
            <div>
              <p className="font-semibold text-ink/80">Research sources</p>
              <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                {meta.sources.slice(0, 6).map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer" className="underline decoration-line-strong hover:text-pine">
                      {s.title ?? new URL(s.url).hostname}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TripNotes({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-line px-4 py-2.5 text-[12.5px] leading-snug text-muted">
      <p className={cn(!open && "line-clamp-2")}>{text}</p>
      {text.length > 140 && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="mt-0.5 text-[12px] font-semibold text-forest hover:underline">
          {open ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  );
}
