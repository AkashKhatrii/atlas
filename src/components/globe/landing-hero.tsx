"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { useAutoSpin } from "@/lib/globe/use-auto-spin";
import { useWorldCountries } from "@/lib/globe/use-world-countries";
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
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => spin.hold(Boolean(picked) || listOpen), [picked, listOpen, spin]);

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
    <img src="/globe/earth-static.jpg" alt="" className="absolute left-1/2 top-1/2 w-[min(80vw,560px)] -translate-x-1/2 -translate-y-1/2 rounded-full" />
  );

  return (
    <section ref={ref} className="relative h-[100dvh] w-full overflow-hidden bg-[#02030a]" aria-label="Spin the globe and pick a country">
      <GlobeBoundary fallback={still}>
        {world ? (
          <LandingGlobe world={world} live={live} onPick={(code, name) => setPicked({ code, name })} running={spin.running} interacted={spin.interacted} active={inView} />
        ) : (
          still
        )}
      </GlobeBoundary>
      <div className="pointer-events-none absolute inset-0">{overlay}</div>
      <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 flex-col items-center gap-3">
        {card && <CountryCard card={card} onExplore={(code) => router.push(`/explore?country=${code}`)} onClose={() => setPicked(null)} />}
        {listOpen ? (
          <CountryListDialog countries={list} onPick={(code, name) => { setPicked({ code, name }); setListOpen(false); }} onClose={() => setListOpen(false)} />
        ) : (
          <button type="button" onClick={() => setListOpen(true)} className="floating rounded-xl px-3.5 py-2 text-[13px] font-semibold text-pine">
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
