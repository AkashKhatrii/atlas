"use client";

import {
  BedDouble,
  CalendarClock,
  Check,
  CircleAlert,
  Coffee,
  ExternalLink,
  Info,
  LogOut,
  Luggage,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  Sunrise,
  Trash,
  Utensils,
  X,
} from "lucide-react";
import { DropdownMenu as DM } from "radix-ui";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Input, Select, Textarea } from "@/components/ui/input";
import type { PlaceDetail } from "@/features/destinations/summary";
import type { DayItem, MealKind, Reservation, RestaurantPick, TripDay, TripStop } from "@/features/itineraries/types";
import { formatClock, type DayTimeline, type Section, type TimelineConflict, type TimelineItem } from "@/features/itineraries/timeline";
import { formatPriceRange } from "@/lib/money";
import { formatDuration } from "@/lib/units";
import { cn, uid } from "@/lib/utils";

type Visit = Extract<TimelineItem, { type: "visit" }>;
type Meal = Extract<TimelineItem, { type: "meal" }>;
type Custom = Extract<TimelineItem, { type: "custom" }>;

const SECTION_META: Record<Section, { label: string; icon: typeof Sun }> = {
  morning: { label: "Morning", icon: Sunrise },
  lunch: { label: "Lunch", icon: Utensils },
  afternoon: { label: "Afternoon", icon: Sun },
  evening: { label: "Evening", icon: Moon },
};

export function SectionHeader({ section }: { section: Section }) {
  const { label, icon: Icon } = SECTION_META[section];
  return (
    <li aria-hidden className="flex items-center gap-1.5 pb-0.5 pl-1 pt-2.5 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-faint">
      <Icon className="size-3" /> {label}
    </li>
  );
}

/** Left time rail shared by every timeline row. */
export function Rail({ start, end, fixed, children }: { start?: number; end?: number; fixed?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[34px_minmax(0,1fr)] gap-1 sm:grid-cols-[40px_minmax(0,1fr)] sm:gap-1.5">
      <div className="pt-2 text-right text-[11px] font-bold leading-tight tabular-nums text-muted">
        {start !== undefined && (
          <>
            <span className={cn(fixed && "text-pine")} title={fixed ? "Fixed time" : "Planned time"}>
              {formatClock(start)}
            </span>
            {end !== undefined && <span className="block font-semibold text-faint">{formatClock(end)}</span>}
          </>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const STAY_EVENT = {
  checkin: { icon: BedDouble, label: "Check in", hint: "Confirm times with your hotel" },
  checkout: { icon: LogOut, label: "Check out", hint: "Store bags if needed" },
  luggage: { icon: Luggage, label: "Drop bags", hint: "Rooms are usually ready mid-afternoon" },
} as const;

export function StayEventRow({ item }: { item: Extract<TimelineItem, { type: "checkin" | "checkout" | "luggage" }> }) {
  const { icon: Icon, label, hint } = STAY_EVENT[item.type];
  const untimed = "untimed" in item && item.untimed;
  return (
    <Rail start={untimed ? undefined : item.start}>
      <div className="flex items-center gap-2 rounded-lg border border-dashed border-line px-2.5 py-1.5 text-[12px] text-muted">
        <Icon className="size-3.5 text-forest" />
        <span>
          <span className="font-bold text-ink">{label}</span> · {item.stayName}
        </span>
        <span className="ml-auto text-[10.5px] text-faint">{hint}</span>
      </div>
    </Rail>
  );
}

export function EveningRow({ item }: { item: Extract<TimelineItem, { type: "evening" }> }) {
  return (
    <Rail start={item.start}>
      <p className="flex items-start gap-2 rounded-lg bg-sage-50/60 px-2.5 py-1.5 text-[12px] italic leading-snug text-muted">
        {item.start < 17 * 60 ? <Coffee className="mt-0.5 size-3.5 shrink-0 text-forest" /> : <Moon className="mt-0.5 size-3.5 shrink-0 text-forest" />} {item.text}
      </p>
    </Rail>
  );
}

const PRICE = ["$", "$$", "$$$", "$$$$"] as const;

/** Lunch or dinner: sourced dining areas, the traveller's own restaurants, skip, time and search. */
export function MealRow({
  item,
  vegetarian,
  onChange,
}: {
  item: Meal;
  vegetarian: boolean;
  onChange: (next: DayItem) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editingTime, setEditingTime] = useState(false);
  const base: DayItem = item.item ?? { id: uid(), kind: "meal", meal: item.meal };
  const userPicks = base.restaurants ?? [];
  const label = item.meal === "lunch" ? "Lunch" : "Dinner";
  const query = `${vegetarian ? "vegetarian " : ""}restaurants near ${item.near ?? ""}`.trim();
  const save = (patch: Partial<DayItem>) => onChange({ ...base, ...patch });

  return (
    <Rail start={item.start} end={item.end} fixed={item.fixed}>
      <div className="rounded-xl border border-sand/50 bg-sand-50/70 px-2.5 py-2">
        <div className="flex items-center gap-2">
          <Utensils className="size-3.5 text-demo" />
          <span className="text-[13px] font-bold text-ink">{label}</span>
          {item.withinStopId && <span className="truncate text-[11px] text-muted">during your time at {item.near ?? "this stop"}</span>}
          {!item.withinStopId && item.near && <span className="truncate text-[11px] text-muted">near {item.near}</span>}
          {vegetarian && <Badge tone="user">Vegetarian</Badge>}
          <DM.Root>
            <DM.Trigger aria-label={`${label} options`} className="ml-auto grid size-6 place-items-center rounded-md text-faint hover:bg-white/70 hover:text-pine">
              <Plus className="size-3.5" />
            </DM.Trigger>
            <DM.Portal>
              <DM.Content align="end" sideOffset={4} className="panel z-[60] w-52 p-1">
                <MenuItem onSelect={() => setAdding(true)} icon={Plus}>
                  Add your restaurant
                </MenuItem>
                <MenuItem onSelect={() => setEditingTime(true)} icon={CalendarClock}>
                  {base.time ? "Change time" : "Set a time"}
                </MenuItem>
                <MenuItem onSelect={() => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`, "_blank", "noopener")} icon={Search}>
                  Search nearby (Google Maps)
                </MenuItem>
                <MenuItem onSelect={() => save({ skipped: true })} icon={X}>
                  Skip {label.toLowerCase()}
                </MenuItem>
              </DM.Content>
            </DM.Portal>
          </DM.Root>
        </div>

        {editingTime && (
          <div className="mt-1.5 flex items-center gap-2 pl-5">
            <Input
              type="time"
              aria-label={`${label} time`}
              defaultValue={base.time ?? formatClock(item.start)}
              className="h-8 w-28"
              onBlur={(e) => {
                save({ time: e.target.value || undefined });
                setEditingTime(false);
              }}
            />
            {base.time && (
              <button type="button" className="text-[11.5px] font-semibold text-forest hover:underline" onClick={() => { save({ time: undefined }); setEditingTime(false); }}>
                Let ATLAS place it
              </button>
            )}
          </div>
        )}

        <ul className="mt-1 flex flex-col gap-1 pl-5">
          {item.suggestions.map((pick) => (
            <RestaurantLine
              key={pick.id}
              pick={pick}
              onRemove={pick.provenance === "user" ? () => save({ restaurants: userPicks.filter((p) => p.id !== pick.id) }) : undefined}
            />
          ))}
          {!item.suggestions.length && (
            <li className="text-[11.5px] leading-snug text-muted">
              ATLAS has no verified dining research here yet. Add your own pick or search nearby.
            </li>
          )}
        </ul>

        {adding && (
          <RestaurantForm
            onCancel={() => setAdding(false)}
            onSave={(pick) => {
              save({ restaurants: [...userPicks, pick], skipped: undefined });
              setAdding(false);
            }}
          />
        )}
      </div>
    </Rail>
  );
}

function RestaurantLine({ pick, onRemove }: { pick: RestaurantPick; onRemove?: () => void }) {
  return (
    <li className="group/pick text-[12px] leading-snug">
      <div className="flex items-center gap-1.5">
        <span className="font-semibold text-ink">{pick.name}</span>
        {pick.kind === "area" ? <Badge tone="estimate">Dining area</Badge> : <Badge tone="user">Your pick</Badge>}
        {pick.cuisine && <span className="text-muted">{pick.cuisine}</span>}
        {pick.priceRange && <span className="text-muted">{pick.priceRange}</span>}
        {pick.rating && (
          <a href={pick.rating.source.url} target="_blank" rel="noreferrer" className="text-muted underline-offset-2 hover:underline">
            ★ {pick.rating.value}
          </a>
        )}
        {onRemove && (
          <button type="button" aria-label={`Remove ${pick.name}`} onClick={onRemove} className="ml-auto grid size-5 place-items-center rounded text-faint opacity-0 hover:text-danger group-hover/pick:opacity-100 max-md:opacity-100">
            <X className="size-3" />
          </button>
        )}
      </div>
      {(pick.note || pick.location) && <p className="text-muted">{[pick.location, pick.note].filter(Boolean).join(" · ")}</p>}
      {pick.source && (
        <a href={pick.source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-forest hover:underline">
          <ExternalLink className="size-2.5" /> {pick.source.title ?? "Source"}
          {pick.source.retrievedAt && <span className="text-faint">· checked {pick.source.retrievedAt.slice(0, 10)}</span>}
        </a>
      )}
    </li>
  );
}

function RestaurantForm({ onSave, onCancel }: { onSave: (pick: RestaurantPick) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  return (
    <form
      className="mt-2 grid grid-cols-2 gap-1.5 pl-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSave({
          id: uid(),
          kind: "venue",
          name: name.trim(),
          cuisine: cuisine.trim() || undefined,
          priceRange: (price || undefined) as RestaurantPick["priceRange"],
          note: note.trim() || undefined,
          provenance: "user",
        });
      }}
    >
      <Input autoFocus required placeholder="Restaurant name" aria-label="Restaurant name" value={name} onChange={(e) => setName(e.target.value)} className="col-span-2 h-8" />
      <Input placeholder="Cuisine" aria-label="Cuisine" value={cuisine} onChange={(e) => setCuisine(e.target.value)} className="h-8" />
      <Select aria-label="Price range" value={price} onChange={(e) => setPrice(e.target.value)} className="h-8">
        <option value="">Price</option>
        {PRICE.map((p) => (
          <option key={p}>{p}</option>
        ))}
      </Select>
      <Input placeholder="Note (booking, address…)" aria-label="Restaurant note" value={note} onChange={(e) => setNote(e.target.value)} className="col-span-2 h-8" />
      <div className="col-span-2 flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="text-[12px] font-semibold text-muted hover:text-ink">
          Cancel
        </button>
        <button type="submit" className="rounded-md bg-pine px-2.5 py-1 text-[12px] font-bold text-paper hover:bg-forest">
          Save
        </button>
      </div>
    </form>
  );
}

const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];

/** Free time or a custom activity the traveller added. */
export function CustomRow({ item, onChange, onRemove }: { item: Custom; onChange: (next: DayItem) => void; onRemove: () => void }) {
  const data = item.item;
  const done = Boolean(data.completed);
  return (
    <Rail start={item.start} end={item.end} fixed={item.fixed}>
      <div className={cn("rounded-xl border border-dashed border-line-strong bg-white/50 px-2.5 py-1.5", done && "opacity-60")}>
        <div className="flex items-center gap-1.5">
          <Coffee className="size-3.5 shrink-0 text-forest" />
          <Input
            aria-label="Activity name"
            defaultValue={data.title}
            placeholder={data.kind === "free" ? "Free time" : "Activity"}
            onBlur={(e) => e.target.value.trim() !== (data.title ?? "") && onChange({ ...data, title: e.target.value.trim() || undefined })}
            className={cn("h-7 min-w-0 flex-1 border-transparent bg-transparent px-1 text-[13px] font-bold shadow-none focus:border-line", done && "line-through")}
          />
          <button
            type="button"
            aria-label={done ? "Mark as not done" : "Mark as done"}
            aria-pressed={done}
            onClick={() => onChange({ ...data, completed: !done || undefined })}
            className={cn("grid size-6 place-items-center rounded-md hover:bg-sage-50", done ? "text-forest" : "text-faint")}
          >
            <Check className="size-3.5" />
          </button>
          <button type="button" aria-label="Remove item" onClick={onRemove} className="grid size-6 place-items-center rounded-md text-faint hover:bg-danger/10 hover:text-danger">
            <Trash className="size-3.5" />
          </button>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5">
          <Input
            type="time"
            aria-label="Start time"
            defaultValue={data.time}
            onBlur={(e) => (e.target.value || undefined) !== data.time && onChange({ ...data, time: e.target.value || undefined })}
            className="h-7 w-[6.5rem] text-[12px]"
          />
          <Select
            aria-label="Duration"
            value={data.durationMin ?? 60}
            onChange={(e) => onChange({ ...data, durationMin: Number(e.target.value) })}
            className="h-7 w-auto text-[12px]"
          >
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {formatDuration(m)}
              </option>
            ))}
          </Select>
          {!data.time && <span className="text-[11px] text-faint">Placed after your stops</span>}
        </div>
      </div>
    </Rail>
  );
}

function MenuItem({ onSelect, icon: Icon, children, disabled }: { onSelect: () => void; icon: typeof Sun; children: React.ReactNode; disabled?: boolean }) {
  return (
    <DM.Item
      disabled={disabled}
      onSelect={onSelect}
      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-sage-50"
    >
      <Icon className="size-3.5" /> {children}
    </DM.Item>
  );
}

/** Adds free time, a custom activity, or restores a skipped meal. */
export function AddDayItemMenu({ day, onAdd }: { day: TripDay; onAdd: (item: DayItem) => void }) {
  const skipped = (meal: MealKind) => day.items?.find((i) => i.kind === "meal" && i.meal === meal && i.skipped);
  return (
    <DM.Root>
      <DM.Trigger className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-bold text-forest hover:bg-sage-50">
        <Plus className="size-3.5" /> Activity or break
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="start" sideOffset={4} className="panel z-[60] w-52 p-1">
          <MenuItem icon={Coffee} onSelect={() => onAdd({ id: uid(), kind: "free", title: "Free time", durationMin: 60 })}>
            Free time
          </MenuItem>
          <MenuItem icon={CalendarClock} onSelect={() => onAdd({ id: uid(), kind: "activity", title: "New activity", durationMin: 60 })}>
            Custom activity
          </MenuItem>
          {(["lunch", "dinner"] as const).map((meal) => {
            const item = skipped(meal);
            return item ? (
              <MenuItem key={meal} icon={Utensils} onSelect={() => onAdd({ ...item, skipped: undefined })}>
                Add {meal} back
              </MenuItem>
            ) : null;
          })}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

/** Conflicts, applied instructions and ATLAS's practical advice for the day. */
export function DayBriefing({ timeline, onSelectStop }: { timeline: DayTimeline; onSelectStop: (stopId: string) => void }) {
  const [more, setMore] = useState(false);
  const warnings = timeline.conflicts.filter((c) => c.severity === "warning");
  const infos = timeline.conflicts.filter((c) => c.severity === "info");
  const tips = more ? timeline.tips : timeline.tips.slice(0, 2);
  if (!warnings.length && !infos.length && !timeline.tips.length && !timeline.instructions.applied.length) return null;
  return (
    <div className="mx-1 mb-2 flex flex-col gap-1.5">
      {timeline.instructions.applied.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-faint">Following</span>
          {timeline.instructions.applied.map((label) => (
            <Badge key={label} tone="user">
              {label}
            </Badge>
          ))}
        </div>
      )}
      {warnings.map((c) => (
        <ConflictLine key={c.id} conflict={c} onSelectStop={onSelectStop} />
      ))}
      {infos.map((c) => (
        <ConflictLine key={c.id} conflict={c} onSelectStop={onSelectStop} />
      ))}
      {timeline.tips.length > 0 && (
        <div className="rounded-lg bg-sage-50/70 px-2.5 py-2">
          <p className="flex items-center gap-1.5 text-[10.5px] font-extrabold uppercase tracking-[0.14em] text-forest">
            <Sparkles className="size-3" /> ATLAS advice
          </p>
          <ul className="mt-1 flex flex-col gap-1 text-[12px] leading-snug text-ink/85">
            {tips.map((tip) => (
              <li key={tip.id} className="flex gap-1.5">
                <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-forest/60" />
                <span>{tip.text}</span>
              </li>
            ))}
          </ul>
          {timeline.tips.length > 2 && (
            <button type="button" onClick={() => setMore((v) => !v)} className="mt-1 text-[11.5px] font-semibold text-forest hover:underline">
              {more ? "Show less" : `${timeline.tips.length - 2} more`}
            </button>
          )}
        </div>
      )}
      {timeline.hasPendingTravel && (
        <p className="text-[11px] text-faint">Some legs are still routing; their slots use a 30-minute planning buffer until times arrive.</p>
      )}
    </div>
  );
}

function ConflictLine({ conflict, onSelectStop }: { conflict: TimelineConflict; onSelectStop: (stopId: string) => void }) {
  const warning = conflict.severity === "warning";
  const Icon = warning ? CircleAlert : Info;
  const body = (
    <>
      <Icon className="mt-0.5 size-3.5 shrink-0" /> <span>{conflict.message}</span>
    </>
  );
  const cls = cn(
    "flex w-full items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[12px] leading-snug",
    warning ? "bg-sand-50 text-demo" : "bg-[var(--tint-estimate-bg)] text-[var(--tint-estimate-fg)]",
  );
  return conflict.stopId ? (
    <button type="button" className={cn(cls, "hover:brightness-[0.98]")} onClick={() => onSelectStop(conflict.stopId!)}>
      {body}
    </button>
  ) : (
    <p className={cls}>{body}</p>
  );
}

/** Expanded details and controls for a stop. Facts are shown only where the catalogue records them. */
export function ActivityDetails({
  stop,
  visit,
  detail,
  days,
  dayId,
  inTrip,
  conflicts,
  onTiming,
  onReservation,
  onMove,
  onReplace,
  onInstructions,
}: {
  stop: TripStop;
  visit: Visit | undefined;
  detail: PlaceDetail | undefined;
  days: { id: string; label: string }[];
  dayId: string;
  inTrip: Set<string>;
  conflicts: TimelineConflict[];
  onTiming: (timing: { startTime?: string | null; durationMin?: number | null }) => void;
  onReservation: (reservation: Reservation | null) => void;
  onMove: (dayId: string) => void;
  onReplace: (slug: string) => void;
  onInstructions: (text: string) => void;
}) {
  const place = detail?.place;
  const [booking, setBooking] = useState(Boolean(stop.reservation));
  const alternatives = (detail?.nearby ?? []).filter((p) => !inTrip.has(p.slug) && p.kind === "attraction").slice(0, 6);
  const durationLabel =
    visit?.durationSource === "user" ? "your length" : visit?.durationSource === "guide" ? `guide: ${place?.recommendedDuration?.label ?? "catalogue"}` : "estimate";
  const sources = [
    place?.openingHours?.sourceUrl && { url: place.openingHours.sourceUrl, label: "Opening hours" },
    ...(place?.admission ?? []).flatMap((a) => (a.sourceUrl ? [{ url: a.sourceUrl, label: `Prices (${a.label})` }] : [])),
    place?.facts.wikipediaUrl && { url: place.facts.wikipediaUrl, label: "Wikipedia" },
  ].filter(Boolean) as { url: string; label: string }[];

  return (
    <div className="flex flex-col gap-2.5 border-t border-line px-3 pb-3 pt-2.5 text-[12px] leading-snug text-muted">
      {conflicts.map((c) => (
        <p key={c.id} className="flex items-start gap-1.5 rounded-md bg-sand-50 px-2 py-1.5 text-demo">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" /> {c.message}
        </p>
      ))}
      {place?.summary && <p className="text-ink/85">{place.summary}</p>}

      <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-2 gap-y-1.5">
        {visit && (
          <>
            <dt className="font-semibold text-ink">Planned</dt>
            <dd>
              {formatClock(visit.start)}–{formatClock(visit.end)} · {formatDuration(visit.durationMin)}{" "}
              <span className="text-faint">({durationLabel})</span>
            </dd>
          </>
        )}
        <dt className="font-semibold text-ink">Hours</dt>
        <dd>
          {place?.openingHours ? (
            <>
              {place.openingHours.label} <Badge tone="live">Recorded</Badge>
            </>
          ) : (
            <span>Not recorded by ATLAS — check the official site before you go.</span>
          )}
        </dd>
        {place && place.admission.length > 0 && (
          <>
            <dt className="font-semibold text-ink">Admission</dt>
            <dd className="flex flex-col gap-0.5">
              {place.admission.map((price) => (
                <span key={price.label}>
                  {price.label}: <span className="font-semibold text-ink">{formatPriceRange(price, price.currency)}</span>{" "}
                  <Badge tone={price.confidence === "verified" ? "live" : "estimate"}>
                    {price.confidence === "verified" ? "Verified" : "Estimate"}
                    {price.asOf ? ` · ${price.asOf}` : ""}
                  </Badge>
                </span>
              ))}
            </dd>
          </>
        )}
        {place?.gettingThere[0] && (
          <>
            <dt className="font-semibold text-ink">Getting there</dt>
            <dd>{place.gettingThere[0]}</dd>
          </>
        )}
      </dl>

      {(place?.tips.length ?? 0) > 0 && (
        <div>
          <p className="font-semibold text-ink">Know before you go</p>
          <ul className="mt-0.5 list-disc pl-4">
            {place!.tips.slice(0, 3).map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        </div>
      )}
      {(stop.activities?.length || stop.aiNote) && (
        <div>
          <p className="flex items-center gap-1 font-semibold text-ink">
            <Sparkles className="size-3 text-forest" /> ATLAS suggestion
          </p>
          {stop.activities?.length ? (
            <ul className="mt-0.5 list-disc pl-4">
              {stop.activities.map((activity) => (
                <li key={activity}>{activity}</li>
              ))}
            </ul>
          ) : null}
          {stop.aiNote && <p className="mt-0.5">{stop.aiNote}</p>}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex flex-col gap-0.5 font-semibold text-ink">
          Start
          <span className="flex items-center gap-1">
            <Input
              type="time"
              aria-label="Start time"
              defaultValue={stop.startTime ?? (visit ? formatClock(visit.start) : "")}
              key={stop.startTime ?? "auto"}
              onBlur={(e) => {
                const value = e.target.value;
                if (!value) return onTiming({ startTime: null });
                if (value !== (stop.startTime ?? (visit ? formatClock(visit.start) : ""))) onTiming({ startTime: value });
              }}
              className="h-8 text-[12px]"
            />
          </span>
          {stop.startTime && !stop.reservation?.time && (
            <button type="button" onClick={() => onTiming({ startTime: null })} className="text-left text-[11px] font-semibold text-forest hover:underline">
              Let ATLAS schedule it
            </button>
          )}
        </label>
        <label className="flex flex-col gap-0.5 font-semibold text-ink">
          Length
          <Select
            aria-label="Visit length"
            value={stop.durationMin ?? ""}
            onChange={(e) => onTiming({ durationMin: e.target.value ? Number(e.target.value) : null })}
            className="h-8 text-[12px]"
          >
            <option value="">{visit && visit.durationSource !== "user" ? `Auto (${formatDuration(visit.durationMin)})` : "Auto"}</option>
            {DURATIONS.map((m) => (
              <option key={m} value={m}>
                {formatDuration(m)}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-0.5 font-semibold text-ink">
          Day
          <Select aria-label="Move to day" value={dayId} onChange={(e) => onMove(e.target.value)} className="h-8 text-[12px]">
            {days.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-0.5 font-semibold text-ink">
          Replace with
          <Select
            aria-label="Replace with a nearby place"
            value=""
            disabled={!alternatives.length}
            onChange={(e) => e.target.value && onReplace(e.target.value)}
            className="h-8 text-[12px]"
          >
            <option value="">{alternatives.length ? "Nearby alternative…" : "No nearby alternatives"}</option>
            {alternatives.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name} · {p.distanceKm < 10 ? p.distanceKm.toFixed(1) : Math.round(p.distanceKm)} km
              </option>
            ))}
          </Select>
        </label>
      </div>

      <div className="rounded-lg border border-line bg-white/60 px-2.5 py-2">
        <label className="flex items-center gap-2 font-semibold text-ink">
          <input
            type="checkbox"
            checked={booking}
            onChange={(e) => {
              setBooking(e.target.checked);
              if (!e.target.checked) onReservation(null);
            }}
            className="size-3.5 accent-[var(--color-forest)]"
          />
          I have a booking
          {stop.reservation?.confirmed && <Badge tone="live">Confirmed</Badge>}
        </label>
        {booking && (
          <form
            className="mt-1.5 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-1.5"
            onBlur={(e) => {
              const form = e.currentTarget;
              if (form.contains(e.relatedTarget as Node | null)) return;
              const data = new FormData(form);
              onReservation({
                time: String(data.get("time") || "") || undefined,
                ref: String(data.get("ref") || "").trim() || undefined,
                confirmed: data.get("confirmed") === "on",
              });
            }}
            onSubmit={(e) => e.preventDefault()}
          >
            <Input name="time" type="time" aria-label="Booked time" defaultValue={stop.reservation?.time} className="h-8 text-[12px]" />
            <Input name="ref" aria-label="Booking reference" placeholder="Booking reference" defaultValue={stop.reservation?.ref} className="h-8 text-[12px]" />
            <label className="col-span-2 flex items-center gap-2 text-[11.5px]">
              <input name="confirmed" type="checkbox" defaultChecked={stop.reservation?.confirmed ?? true} className="size-3.5 accent-[var(--color-forest)]" />
              Confirmed — keep it when the plan is regenerated
            </label>
          </form>
        )}
      </div>

      <label className="flex flex-col gap-0.5 font-semibold text-ink">
        Instructions for this stop
        <Textarea
          rows={2}
          defaultValue={stop.instructions}
          placeholder="Visit around sunset. Book the guided tour."
          onBlur={(e) => e.target.value.trim() !== (stop.instructions ?? "") && onInstructions(e.target.value.trim())}
        />
      </label>

      {sources.length > 0 && (
        <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
          <span className="font-semibold text-faint">Sources</span>
          {sources.map((s) => (
            <a key={s.url + s.label} href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-forest hover:underline">
              <ExternalLink className="size-2.5" /> {s.label}
            </a>
          ))}
        </p>
      )}
    </div>
  );
}
