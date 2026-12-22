"use client";

import { CalendarPlus, Link2, Printer, Share2 } from "lucide-react";
import Link from "next/link";
import { DropdownMenu as DM } from "radix-ui";
import { Button } from "@/components/ui/button";
import type { PlaceSummary } from "@/features/destinations/summary";
import { buildIcs, icsFileName } from "@/features/itineraries/calendar";
import { shareUrl } from "@/features/itineraries/share";
import type { NightStay, Trip } from "@/features/itineraries/types";
import { cn } from "@/lib/utils";
import { toast } from "@/stores/toast";

const itemClass =
  "flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-2 text-[13px] outline-none data-[highlighted]:bg-sage-50 data-[disabled]:cursor-default data-[disabled]:opacity-45";

export function ShareMenu({ trip, places, stays }: { trip: Trip; places: Map<string, PlaceSummary>; stays: (NightStay | null)[] }) {
  const copyLink = async () => {
    try {
      const url = await shareUrl(trip, window.location.origin);
      await navigator.clipboard.writeText(url);
      toast({
        title: "Share link copied",
        description: "Anyone with the link sees this version of the trip. Expenses and private notes aren’t included.",
      });
    } catch (error) {
      toast({ tone: "error", title: "Couldn't copy the link", description: (error as Error).message });
    }
  };

  const downloadCalendar = () => {
    const ics = buildIcs(trip, (slug) => places.get(slug)?.name ?? slug, stays);
    if (!ics) return;
    const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = icsFileName(trip);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ title: "Calendar file downloaded", description: "Open it to add one all-day event per trip day." });
  };

  return (
    <DM.Root>
      <DM.Trigger asChild>
        <Button size="sm" variant="ghost" aria-label="Share or export this trip">
          <Share2 /> Share
        </Button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={4} className="panel z-[60] w-72 p-1">
          <DM.Item onSelect={copyLink} className={itemClass}>
            <Link2 className="mt-0.5 size-4 shrink-0 text-forest" />
            <span>
              <span className="block font-semibold text-ink">Copy share link</span>
              <span className="block text-[12px] text-muted">Read-only. Later changes need a new link.</span>
            </span>
          </DM.Item>
          <DM.Item asChild className={itemClass}>
            <Link href={`/print/${trip.id}`} target="_blank">
              <Printer className="mt-0.5 size-4 shrink-0 text-forest" />
              <span>
                <span className="block font-semibold text-ink">Print or save as PDF</span>
                <span className="block text-[12px] text-muted">A clean day-by-day page.</span>
              </span>
            </Link>
          </DM.Item>
          <DM.Item onSelect={downloadCalendar} disabled={!trip.startDate} className={cn(itemClass)}>
            <CalendarPlus className="mt-0.5 size-4 shrink-0 text-forest" />
            <span>
              <span className="block font-semibold text-ink">Add to calendar</span>
              <span className="block text-[12px] text-muted">
                {trip.startDate ? "Downloads an .ics file, one event per day." : "Set a start date first."}
              </span>
            </span>
          </DM.Item>
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
