"use client";

import { ArrowRight, Luggage } from "lucide-react";
import Link from "next/link";
import { useTrips } from "@/features/itineraries/hooks";

/** "Continue: Switzerland 2027" for returning visitors; nothing for first-timers. */
export function ContinueTrip() {
  const { data: trips } = useTrips();
  const latest = trips?.length ? [...trips].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] : null;
  if (!latest) return null;
  return (
    <Link
      href={`/trips/${latest.id}`}
      className="mt-5 inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2.5 text-[13px] text-white hover:border-white/50"
    >
      <Luggage className="size-4 text-white" />
      <span>
        Continue planning <span className="font-semibold">{latest.name}</span>
      </span>
      <ArrowRight className="size-3.5 text-white/70" />
    </Link>
  );
}
