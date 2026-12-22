"use client";

import { useMutation } from "@tanstack/react-query";
import { ArrowRight, BedDouble, LoaderCircle, RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import type { StayPlan } from "@/features/itineraries/stay-planner";
import { applyStays, dayDate } from "@/features/itineraries/operations";
import type { Trip } from "@/features/itineraries/types";
import { formatDuration } from "@/lib/units";
import { toast } from "@/stores/toast";

async function fetchPlan(trip: Trip): Promise<StayPlan> {
  const res = await fetch("/api/stays/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ trip }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Couldn't compare stays (${res.status})`);
  }
  return ((await res.json()) as { plan: StayPlan }).plan;
}

const time = (m: number) => (Number.isFinite(m) ? formatDuration(m) : "no route");

export function StayPlanDialog({
  trip,
  open,
  onOpenChange,
  edit,
}: {
  trip: Trip;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  edit: (op: (t: Trip) => Trip) => void;
}) {
  const plan = useMutation({ mutationFn: fetchPlan });
  const { mutate, reset } = plan;
  useEffect(() => {
    if (open) mutate(trip);
    else reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- compare once per opening, for the trip as it was then
  }, [open]);

  const data = plan.data;
  const changed = data?.nights.filter((n) => !n.locked && n.slug !== n.current?.slug) ?? [];
  const totalBefore = data ? data.current.travelMin + data.current.changes * data.checkoutMinutes : 0;
  const totalAfter = data ? data.suggested.travelMin + data.suggested.changes * data.checkoutMinutes : 0;

  const apply = () => {
    if (!data) return;
    const before = trip;
    edit((t) =>
      applyStays(
        t,
        t.days.map((_, i) => data.nights.find((n) => n.dayIndex === i)?.slug ?? null),
      ),
    );
    onOpenChange(false);
    toast({
      title: "Stays planned",
      description: "Each day now starts and ends at its stay. Routes and budget are updating.",
      action: { label: "Undo", onClick: () => edit(() => ({ ...before, updatedAt: new Date().toISOString() })) },
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="Where to stay"
        description="ATLAS compares nearby towns for each night by real routed travel time to that evening's last stop and the next morning's first stop."
        className="max-w-lg"
      >
        {plan.isPending && (
          <p className="flex items-center gap-2 py-6 text-[13px] text-muted" role="status">
            <LoaderCircle className="size-4 animate-spin" /> Comparing towns on the timetable… this can take a few seconds.
          </p>
        )}

        {plan.isError && (
          <div className="py-4" role="alert">
            <p className="text-[13px] text-danger">{(plan.error as Error).message}</p>
            <Button size="sm" variant="secondary" className="mt-3" onClick={() => mutate(trip)}>
              <RotateCcw /> Try again
            </Button>
          </div>
        )}

        {data && data.nights.length === 0 && (
          <p className="py-4 text-[13px] text-muted">Add stops to your days first, then ATLAS can suggest where to stay.</p>
        )}

        {data && data.nights.length > 0 && (
          <>
            <ol className="max-h-[46vh] divide-y divide-line overflow-y-auto rounded-xl border border-line scroll-thin">
              {data.nights.map((n) => {
                const moved = n.current && n.current.slug !== n.slug;
                const date = dayDate(trip, n.dayIndex);
                return (
                  <li key={n.dayIndex} className="flex items-center gap-3 px-3 py-2.5" data-plan-night={n.dayIndex + 1}>
                    <BedDouble className="size-4 shrink-0 text-forest" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-faint">
                        Night {n.dayIndex + 1}
                        {date &&
                          ` · ${new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}`}
                      </p>
                      <p className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-bold text-ink">
                        {moved && (
                          <>
                            <span className="font-semibold text-muted line-through decoration-1">{n.current!.name}</span>
                            <ArrowRight className="size-3.5 text-faint" aria-label="changes to" />
                          </>
                        )}
                        {n.name}
                      </p>
                    </div>
                    <div className="text-right text-[11.5px] tabular-nums text-muted">
                      {moved ? (
                        <>
                          {time(n.current!.travelMin)} → <span className="font-bold text-ink">{time(n.travelMin)}</span>
                        </>
                      ) : (
                        time(n.travelMin)
                      )}
                    </div>
                    {n.locked && <Badge tone="user">Your pick</Badge>}
                  </li>
                );
              })}
            </ol>

            <p className="mt-3 text-[13px] text-ink">
              {changed.length ? (
                <>
                  Travel to and from stays{" "}
                  <span className="font-bold tabular-nums">
                    {formatDuration(totalBefore)} → {formatDuration(totalAfter)}
                  </span>
                  , hotel changes {data.current.changes} → {data.suggested.changes}.
                </>
              ) : (
                "Your current stays already give the least travel."
              )}
            </p>
            <ul className="mt-2 space-y-1 text-[11.5px] text-muted">
              <li>Each hotel change counts as {data.checkoutMinutes} min for packing and moving luggage.</li>
              {data.usesEstimates && <li>Some times are demo estimates because live timetables weren’t available.</li>}
              {data.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
              <li>Stays are town-level. ATLAS doesn’t check hotel availability; lodging costs are curated estimates.</li>
            </ul>
          </>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={apply} disabled={!data || changed.length === 0}>
            Apply {changed.length > 0 ? `${changed.length} change${changed.length > 1 ? "s" : ""}` : "stays"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
