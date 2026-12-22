"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { LANDING_STILL_SRC } from "@/lib/globe/landing-still";
import { useAutoSpin } from "@/lib/globe/use-auto-spin";
import { useWorldCountries } from "@/lib/globe/use-world-countries";
import { landingGlobeFrame, type LandingSafeArea } from "@/lib/globe/landing-frame";
import type { CountryCardData } from "@/lib/globe/types";
import { CountryCard } from "./country-card";
import { CountryListDialog } from "./country-list-dialog";

const LandingGlobe = dynamic(() => import("./landing-globe"), { ssr: false });

class GlobeBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function LandingHero({
  overlay,
  liveCodes,
  cards,
}: {
  overlay: ReactNode;
  liveCodes: string[];
  cards: Record<string, CountryCardData>;
}) {
  const router = useRouter();
  const world = useWorldCountries();
  const spin = useAutoSpin();
  const [picked, setPicked] = useState<{ code: string; name: string } | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [inView, setInView] = useState(true);
  const [safeAreas, setSafeAreas] = useState<LandingSafeArea[]>([]);
  const [globeReady, setGlobeReady] = useState(false);
  const [stillPlace, setStillPlace] = useState<{ left: number; top: number; size: number } | null>(null);
  const markGlobeReady = useCallback(() => setGlobeReady(true), []);
  const ref = useRef<HTMLDivElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => spin.hold(Boolean(picked) || listOpen), [picked, listOpen, spin]);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const measure = () => {
      const next: LandingSafeArea[] = [];
      const copy = root.querySelector("[data-landing-copy]");
      const copyBox = copy?.getBoundingClientRect();
      const rootBox = root.getBoundingClientRect();
      if (copyBox) {
        next.push({
          left: copyBox.left - rootBox.left,
          top: copyBox.top - rootBox.top,
          right: copyBox.right - rootBox.left,
          bottom: copyBox.bottom - rootBox.top,
        });
      }
      const chooseBox = chooseRef.current?.getBoundingClientRect();
      if (chooseBox) {
        next.push({
          left: chooseBox.left - rootBox.left,
          top: chooseBox.top - rootBox.top,
          right: chooseBox.right - rootBox.left,
          bottom: chooseBox.bottom - rootBox.top,
        });
      }
      setSafeAreas(next);
      const copySafe = next[0] ?? { left: 0, top: 0, right: rootBox.width * 0.42, bottom: rootBox.height * 0.55 };
      const phone = window.innerWidth < 768;
      const frame = landingGlobeFrame(rootBox.width, rootBox.height, phone ? 4.05 : 3.45, copySafe);
      setStillPlace({ left: frame.left, top: frame.top, size: frame.radiusPx * 2 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    const copy = root.querySelector("[data-landing-copy]");
    if (copy) observer.observe(copy);
    if (chooseRef.current) observer.observe(chooseRef.current);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [world, listOpen, picked]);

  const live = new Set(liveCodes);
  const list = (world ?? []).map((c) => ({ code: c.code, name: c.name, live: live.has(c.code) }));
  const card = picked
    ? (cards[picked.code.toUpperCase()] ?? {
        code: picked.code.toUpperCase(),
        name: picked.name,
        live: false,
        placeCount: 0,
        cover: null,
      })
    : null;
  const still = (
    // eslint-disable-next-line @next/next/no-img-element -- static fallback texture
    <img
      src={LANDING_STILL_SRC}
      alt=""
      className="absolute z-[2] rounded-full"
      style={
        stillPlace
          ? { left: stillPlace.left, top: stillPlace.top, width: stillPlace.size, height: stillPlace.size }
          : { right: "max(44px, 3.5vw)", top: "50%", width: "min(72vh, 560px)", height: "min(72vh, 560px)", transform: "translateY(-50%)" }
      }
    />
  );

  return (
    <section ref={ref} className="relative h-[100dvh] w-full overflow-hidden bg-[#070b16]" aria-label="Spin the globe and pick a country">
      <GlobeBoundary fallback={still}>
        <div className={globeReady ? undefined : "invisible"}>
          <LandingGlobe
            world={world ?? []}
            live={live}
            onPick={(code, name) => setPicked({ code, name })}
            running={spin.running}
            interacted={spin.interacted}
            active={inView}
            safeAreas={safeAreas}
            onReady={markGlobeReady}
          />
        </div>
        {!globeReady && still}
      </GlobeBoundary>
      <div className="pointer-events-none absolute inset-0 z-[3] bg-gradient-to-b from-[#070b16] via-[#070b16]/75 to-transparent md:bg-gradient-to-r md:from-[#070b16] md:via-[#070b16]/80 md:to-transparent md:via-40%">
        {overlay}
      </div>
      <div className="absolute bottom-6 left-1/2 z-[4] flex -translate-x-1/2 flex-col items-center gap-3">
        {card && <CountryCard card={card} onExplore={(code) => router.push(`/explore?country=${code}`)} onClose={() => setPicked(null)} />}
        {listOpen ? (
          <CountryListDialog countries={list} onPick={(code, name) => { setPicked({ code, name }); setListOpen(false); }} onClose={() => setListOpen(false)} />
        ) : (
          <button ref={chooseRef} type="button" onClick={() => setListOpen(true)} className="rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-[13px] font-semibold text-white hover:border-white/50">
            Choose a country
          </button>
        )}
      </div>
      {!world && (
        <noscript>
          <p className="absolute bottom-20 left-1/2 -translate-x-1/2 text-white">Turn on JavaScript to spin the globe.</p>
        </noscript>
      )}
    </section>
  );
}
