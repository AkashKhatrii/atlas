"use client";

import { Maximize2 } from "lucide-react";
import Link from "next/link";
import { SideSheet } from "@/components/layout/side-sheet";
import { Button } from "@/components/ui/button";
import { usePlaceDetail } from "@/features/destinations/hooks";
import type { PlaceSummary } from "@/features/destinations/summary";
import { DestinationDetail } from "./destination-detail";

export function DestinationPanel({
  slug,
  onClose,
  onSelectRelated,
}: {
  slug: string | null;
  onClose: () => void;
  onSelectRelated: (p: PlaceSummary) => void;
}) {
  const { data, isLoading, isError, error, refetch } = usePlaceDetail(slug);

  return (
    <SideSheet open={Boolean(slug)} onClose={onClose} label="Destination details">
      {isLoading && <PanelSkeleton />}
      {isError && (
        <div className="p-6 pt-14">
          <p className="font-display text-2xl text-pine">Couldn’t load this place</p>
          <p className="mt-2 text-[13px] text-muted">{(error as Error).message}</p>
          <Button className="mt-4" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      )}
      {data && (
        <DestinationDetail
          key={data.place.slug}
          detail={data}
          variant="panel"
          onSelectRelated={onSelectRelated}
          headerActions={
            <Button asChild variant="ghost" size="md">
              <Link href={`/destinations/${data.place.slug}`}>
                <Maximize2 /> Full guide
              </Link>
            </Button>
          }
        />
      )}
    </SideSheet>
  );
}

export function PanelSkeleton() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="h-60 bg-sage-50" />
      <div className="space-y-3 p-5">
        <div className="h-3 w-40 rounded bg-sage-50" />
        <div className="h-9 w-56 rounded bg-sage-50" />
        <div className="h-9 w-32 rounded-lg bg-sage-50" />
        <div className="h-3 w-full rounded bg-sage-50" />
        <div className="h-3 w-11/12 rounded bg-sage-50" />
        <div className="h-3 w-4/5 rounded bg-sage-50" />
      </div>
    </div>
  );
}
