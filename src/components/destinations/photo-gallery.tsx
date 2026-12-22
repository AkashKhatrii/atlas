"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { MediaAsset } from "@/types/domain";

export function PhotoGallery({
  media,
  alt,
  className,
  priority,
}: {
  media: MediaAsset[];
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  if (media.length === 0) {
    return (
      <div className={cn("grid place-items-center bg-sage-50 text-[12px] text-muted", className)}>
        No freely licensed photo available yet.
      </div>
    );
  }
  const photo = media[index];
  const go = (d: number) => setIndex((i) => (i + d + media.length) % media.length);

  return (
    <figure className={cn("group relative overflow-hidden bg-sage-50", className)}>
      <Image
        key={photo.url}
        src={photo.url}
        alt={`${alt} — ${photo.title}`}
        fill
        unoptimized
        priority={priority && index === 0}
        sizes="(max-width: 768px) 100vw, 480px"
        onLoad={() => setLoaded((l) => ({ ...l, [index]: true }))}
        className={cn("object-cover transition-opacity duration-500", loaded[index] ? "opacity-100" : "opacity-0")}
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/45 to-transparent" />

      {media.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous photo"
            onClick={() => go(-1)}
            className="absolute left-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-pine opacity-0 shadow transition-opacity hover:bg-white focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100"
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Next photo"
            onClick={() => go(1)}
            className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-pine opacity-0 shadow transition-opacity hover:bg-white focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100"
          >
            <ChevronRight className="size-4" />
          </button>
          <div className="absolute bottom-7 left-1/2 flex -translate-x-1/2 gap-1.5">
            {media.map((m, i) => (
              <button
                key={m.url}
                type="button"
                aria-label={`Photo ${i + 1} of ${media.length}`}
                onClick={() => setIndex(i)}
                className={cn("h-1.5 rounded-full bg-white transition-all", i === index ? "w-4 opacity-100" : "w-1.5 opacity-60")}
              />
            ))}
          </div>
        </>
      )}

      <figcaption className="absolute inset-x-0 bottom-0 truncate px-3 pb-1.5 text-[10.5px] text-white/85">
        Photo:{" "}
        <a
          href={photo.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="underline decoration-white/40 underline-offset-2 hover:decoration-white"
        >
          {photo.author}
        </a>
        {" · "}
        {photo.licenseUrl ? (
          <a
            href={photo.licenseUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-white/40 underline-offset-2 hover:decoration-white"
          >
            {photo.license}
          </a>
        ) : (
          photo.license
        )}
        {" · Wikimedia Commons"}
      </figcaption>
    </figure>
  );
}
