"use client";

import dynamic from "next/dynamic";
import { LANDING_STILL_SRC } from "@/lib/globe/landing-still";
import { readPersistedMapMode } from "@/lib/maps/map-boot";

function MapLoading() {
  const globe = typeof window !== "undefined" && readPersistedMapMode(window.localStorage.getItem("atlas.map.v1")) === "globe";
  return (
    <div className={`atlas-map-boot relative grid h-full w-full place-items-center ${globe ? "bg-[#070b16] text-white/70" : "bg-[var(--map-boot)]"}`}>
      {globe && (
        // eslint-disable-next-line @next/next/no-img-element -- static globe still shown before WebGL
        <img
          src={LANDING_STILL_SRC}
          alt=""
          className="pointer-events-none absolute left-1/2 top-1/2 size-[min(62vh,560px)] -translate-x-1/2 -translate-y-1/2 rounded-full"
        />
      )}
      <p className="eyebrow animate-pulse">Drawing the map…</p>
    </div>
  );
}

export const AtlasMapLazy = dynamic(() => import("./atlas-map").then((m) => m.AtlasMap), {
  ssr: false,
  loading: () => <MapLoading />,
});
