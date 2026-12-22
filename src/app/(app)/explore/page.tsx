import type { Metadata } from "next";
import { Suspense } from "react";
import { ExploreView } from "@/components/explore/explore-view";
import { LANDING_STILL_SRC } from "@/lib/globe/landing-still";
import { MAP_BOOT_SCRIPT } from "@/lib/maps/map-boot";

export const metadata: Metadata = { title: "Explore" };

export default function ExplorePage() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: MAP_BOOT_SCRIPT }} />
      <link rel="preload" href={LANDING_STILL_SRC} as="image" />
      <Suspense>
        <ExploreView />
      </Suspense>
    </>
  );
}
