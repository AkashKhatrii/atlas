"use client";

import { X } from "lucide-react";
import type { CountryCardData } from "@/lib/globe/types";

export function CountryCard({ card, onExplore, onClose }: { card: CountryCardData; onExplore: (code: string) => void; onClose: () => void }) {
  return (
    <div role="dialog" aria-label={card.name} className="panel pointer-events-auto w-[280px] overflow-hidden rounded-2xl">
      {card.cover && (
        // eslint-disable-next-line @next/next/no-img-element -- remote Commons thumbnail, same as map cards
        <img src={card.cover.url} alt={card.cover.alt} className="h-32 w-full object-cover" />
      )}
      <div className="flex items-start gap-2 p-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-[22px] leading-tight text-pine">{card.name}</h2>
          <p className="mt-0.5 text-[12.5px] text-muted">{card.live ? `${card.placeCount} curated places` : "Coming soon"}</p>
          {card.live && (
            <button
              type="button"
              onClick={() => onExplore(card.code)}
              className="mt-3 rounded-lg bg-pine px-3.5 py-1.5 text-[13px] font-bold text-paper hover:bg-forest"
            >
              Explore {card.name}
            </button>
          )}
        </div>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-sage-50">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}
