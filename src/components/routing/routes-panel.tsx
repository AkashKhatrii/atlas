"use client";

import { ArrowRight, ChevronDown, ExternalLink, LoaderCircle, TriangleExclamationPoint } from "lucide-react";
import { useEffect, useRef } from "react";
import { ConfidenceBadge } from "@/components/budget/confidence-badge";
import { dayColor } from "@/components/map/types";
import { Badge } from "@/components/ui/badge";
import type { PlaceSummary } from "@/features/destinations/summary";
import { setLegMode } from "@/features/itineraries/operations";
import type { Trip } from "@/features/itineraries/types";
import { useLegComparison, type LegState } from "@/features/routing/hooks";
import type { RouteResult } from "@/features/routing/types";
import { JOURNEY_BASIS_LABEL, TRANSPORT_MODE_LABEL, type Journey } from "@/features/transport/types";
import { convert, formatMoney, formatPriceRange } from "@/lib/money";
import { formatDistance, formatDuration, type DistanceUnit } from "@/lib/units";
import { cn } from "@/lib/utils";
import { usePreferences } from "@/stores/preferences";
import { MODE_LABELS, ModeIcon } from "./mode-icon";

const time = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" }) : null;

export function RoutesPanel({
  trip,
  legs,
  places,
  openLeg,
  onOpenLeg,
  edit,
  totals,
}: {
  trip: Trip;
  legs: LegState[];
  places: Map<string, PlaceSummary>;
  openLeg: string | null;
  onOpenLeg: (key: string | null) => void;
  edit: (op: (t: Trip) => Trip) => void;
  totals: { distanceKm: number; durationMin: number; hasDemo: boolean; hasLive: boolean };
}) {
  const unit = usePreferences((s) => s.distanceUnit);
  if (legs.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-line p-4 text-center text-[13px] text-muted">
        Add at least two stops to see routes between them.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-white/60 p-3 text-center">
        <Stat label="Legs" value={String(legs.length)} />
        <Stat label="Distance" value={formatDistance(totals.distanceKm, unit)} />
        <Stat label="Travel time" value={formatDuration(totals.durationMin)} />
      </div>
      {totals.hasDemo && (
        <p className="flex gap-2 rounded-xl bg-demo/10 p-3 text-[12px] leading-relaxed text-ink/80">
          <TriangleExclamationPoint className="mt-0.5 size-3.5 shrink-0 text-demo" />
          Dashed legs are ATLAS estimates: door-to-door times from typical speeds, station access and changes. They are for planning only, not timetables
          or directions.
        </p>
      )}
      <ol className="flex flex-col gap-1.5">
        {legs.map((l) => (
          <LegRow
            key={`${l.leg.kind}:${l.leg.key}:${l.leg.dayIndex}`}
            state={l}
            from={places.get(l.leg.fromSlug)?.name ?? l.leg.fromSlug}
            to={places.get(l.leg.toSlug)?.name ?? l.leg.toSlug}
            open={openLeg === l.leg.key}
            onToggle={() => onOpenLeg(openLeg === l.leg.key ? null : l.leg.key)}
            unit={unit}
            onChooseMode={(mode) => edit((t) => setLegMode(t, l.leg.key, mode))}
            travelers={trip.travelers}
          />
        ))}
      </ol>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-faint">{label}</p>
      <p className="mt-0.5 text-[15px] font-bold tabular-nums text-pine">{value}</p>
    </div>
  );
}

function LegRow({
  state,
  from,
  to,
  open,
  onToggle,
  unit,
  onChooseMode,
  travelers,
}: {
  state: LegState;
  from: string;
  to: string;
  open: boolean;
  onToggle: () => void;
  unit: DistanceUnit;
  onChooseMode: (m: LegState["leg"]["mode"]) => void;
  travelers: number;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open]);
  const { route, isLoading, error, leg } = state;

  return (
    <li ref={ref} className={cn("rounded-xl border bg-white/60 transition-colors", open ? "border-forest/40" : "border-line")}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left">
        <span className="grid size-7 shrink-0 place-items-center rounded-full text-white" style={{ background: dayColor(leg.dayIndex) }}>
          <ModeIcon mode={route?.mode ?? leg.mode} className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-[13px] font-bold text-ink">
            <span className="truncate">{from}</span>
            <ArrowRight className="size-3 shrink-0 text-faint" />
            <span className="truncate">{to}</span>
          </span>
          <span className="text-[11.5px] text-muted">
            Day {leg.dayIndex + 1}
            {leg.kind === "from-stay" ? " · from your stay" : leg.kind === "to-stay" ? " · to your stay" : leg.kind === "from-arrival" ? " · from arrival" : leg.kind === "to-departure" ? " · to departure" : ""} ·{" "}
            {MODE_LABELS[route?.mode ?? leg.mode]}
            {route && ` · ${formatDuration(route.durationMin)} · ${formatDistance(route.distanceKm, unit)}`}
          </span>
        </span>
        {isLoading && <LoaderCircle className="size-4 animate-spin text-faint" />}
        {error && <span className="text-[11.5px] text-danger">Failed</span>}
        {route && <VerificationBadge route={route} />}
        <ChevronDown className={cn("size-4 text-faint transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="border-t border-line px-3 pb-3 pt-2.5">
          {error && <p className="mb-2 text-[12.5px] text-danger">{error.message}</p>}
          {route && <RouteDetail route={route} travelers={travelers} />}
          <ModeComparison state={state} unit={unit} onChoose={onChooseMode} />
        </div>
      )}
    </li>
  );
}

export function VerificationBadge({ route }: { route: RouteResult }) {
  if (route.verification === "demo") return <Badge tone="demo">{route.basis === "estimated" ? "Estimate" : "Rough estimate"}</Badge>;
  if (route.scheduleBasis === "reference-date") return <Badge tone="live">Timetable*</Badge>;
  return <Badge tone="live">Live</Badge>;
}

/** Door to door vs on board, and where the rest of the time goes. */
function JourneyBreakdown({ journey, totalMin }: { journey: Journey; totalMin: number }) {
  return (
    <div className="rounded-lg bg-sage-50/60 px-2.5 py-2 text-[12px] leading-snug">
      <p className="font-semibold text-ink">
        {TRANSPORT_MODE_LABEL[journey.mode]} · {formatDuration(totalMin)} door to door
        {journey.onboardMin > 0 && journey.onboardMin < totalMin && <span className="font-normal text-muted"> · {formatDuration(journey.onboardMin)} on board</span>}
      </p>
      <ul className="mt-1 space-y-0.5 text-muted">
        {journey.segments.map((s, i) => (
          <li key={i} className="flex justify-between gap-3">
            <span>{s.label}</span>
            <span className="tabular-nums">{formatDuration(s.minutes)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-[11px] text-faint">
        {JOURNEY_BASIS_LABEL[journey.basis]} · {journey.provider} · {journey.confidence} confidence
      </p>
    </div>
  );
}

function RouteDetail({ route, travelers }: { route: RouteResult; travelers: number }) {
  const currency = usePreferences((s) => s.currency);
  const price = route.fare ?? route.costEstimate;
  return (
    <div className="space-y-2.5">
      {route.departure && route.arrival && (
        <p className="text-[13px] font-semibold text-ink">
          {time(route.departure)} → {time(route.arrival)}
          {route.transfers !== undefined && (
            <span className="font-normal text-muted">
              {" "}
              · {route.transfers === 0 ? "direct" : `${route.transfers} change${route.transfers > 1 ? "s" : ""}`}
            </span>
          )}
        </p>
      )}
      {route.journey && route.journey.segments.length > 0 && <JourneyBreakdown journey={route.journey} totalMin={route.durationMin} />}
      {route.sections && route.sections.length > 0 && (
        <ol className="relative ml-1 space-y-1.5 border-l border-line-strong pl-3">
          {route.sections.map((s, i) => (
            <li key={i} className="text-[12px] leading-snug">
              <span className={cn("font-semibold", s.kind === "walk" ? "text-muted" : "text-ink")}>{s.label}</span>
              <span className="block text-muted">
                {s.from} {time(s.departure) && `(${time(s.departure)})`} → {s.to} {time(s.arrival) && `(${time(s.arrival)})`}
                {s.operator && ` · ${s.operator}`}
              </span>
            </li>
          ))}
        </ol>
      )}
      {price && (
        <div className="rounded-lg bg-sage-50/60 px-2.5 py-2 text-[12.5px]">
          <div className="flex items-center gap-1.5">
            <span className="text-muted">{route.fare ? "Fare" : "Cost guidance"}</span>
            <span className="font-semibold">{price.amount === 0 ? "Free" : formatPriceRange(price, currency)}</span>
            {price.amount > 0 && <span className="text-faint">{route.mode === "driving" ? "per vehicle" : "per person"}</span>}
            {price.amount > 0 && route.mode !== "driving" && travelers > 1 && (
              <span className="text-faint">
                ·{" "}
                {formatMoney(convert(price.amount, price.currency, currency) * travelers, currency, {
                  approx: price.confidence !== "verified",
                })}{" "}
                for {travelers}
              </span>
            )}
            <span className="ml-auto">
              <ConfidenceBadge confidence={price.confidence} />
            </span>
          </div>
          {price.note && <p className="mt-1 text-[11.5px] leading-snug text-muted">{price.note}</p>}
        </div>
      )}
      {route.notes.map((n) => (
        <p key={n} className="text-[11.5px] leading-snug text-muted">
          {n}
        </p>
      ))}
      <p className="flex flex-wrap items-center gap-1 text-[11px] text-faint">
        {route.provider.url ? (
          <a
            href={route.provider.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-0.5 underline-offset-2 hover:underline"
          >
            {route.provider.attribution} <ExternalLink className="size-2.5" />
          </a>
        ) : (
          route.provider.attribution
        )}
        <span>· fetched {new Date(route.fetchedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
      </p>
    </div>
  );
}

function ModeComparison({
  state,
  unit,
  onChoose,
}: {
  state: LegState;
  unit: DistanceUnit;
  onChoose: (m: LegState["leg"]["mode"]) => void;
}) {
  const rows = useLegComparison(state.leg);
  const currency = usePreferences((s) => s.currency);
  const fastest = Math.min(...rows.map((r) => r.route?.durationMin ?? Infinity));
  return (
    <div className="mt-3">
      <p className="eyebrow mb-1.5">Compare modes</p>
      <div className="overflow-hidden rounded-lg border border-line">
        <table className="w-full text-[12px]">
          <thead className="sr-only">
            <tr>
              <th>Mode</th>
              <th>Duration</th>
              <th>Distance</th>
              <th>Cost</th>
              <th>Source</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const active = r.mode === state.leg.mode;
              const price = r.route?.fare ?? r.route?.costEstimate;
              return (
                <tr
                  key={r.mode}
                  onClick={() => onChoose(r.mode)}
                  className={cn("cursor-pointer border-b border-line last:border-0", active ? "bg-sage-50" : "hover:bg-sage-50/50")}
                  aria-selected={active}
                >
                  <td className="px-2.5 py-1.5">
                    <button
                      type="button"
                      onClick={() => onChoose(r.mode)}
                      className={cn("flex items-center gap-1.5", active ? "font-bold text-pine" : "font-semibold")}
                    >
                      <ModeIcon mode={r.mode} className="size-3.5" /> {MODE_LABELS[r.mode]}
                    </button>
                  </td>
                  <td className={cn("px-1 tabular-nums", r.route?.durationMin === fastest && "font-bold text-forest")}>
                    {r.isLoading ? "…" : r.route ? formatDuration(r.route.durationMin) : "—"}
                  </td>
                  <td className="px-1 tabular-nums text-muted">{r.route ? formatDistance(r.route.distanceKm, unit) : ""}</td>
                  <td className="px-1 tabular-nums text-muted">
                    {price ? (price.amount === 0 ? "Free" : formatPriceRange(price, currency)) : ""}
                  </td>
                  <td className="px-2.5 text-right">{r.route && <VerificationBadge route={r.route} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
