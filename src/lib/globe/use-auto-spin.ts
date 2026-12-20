"use client";

import { useCallback, useEffect, useRef } from "react";
import { initialSpin, spinHold, spinInteracted, spinRunning, type SpinState } from "./auto-spin";

/** Timing only; each globe reads `running()` on every frame and applies its own rotation. */
export function useAutoSpin() {
  const state = useRef<SpinState>(initialSpin());
  const reduced = useRef(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    reduced.current = mq.matches;
    const onChange = () => (reduced.current = mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return {
    running: useCallback(() => spinRunning(state.current, performance.now(), reduced.current), []),
    interacted: useCallback(() => {
      state.current = spinInteracted(state.current, performance.now());
    }, []),
    hold: useCallback((held: boolean) => {
      state.current = spinHold(state.current, held, performance.now());
    }, []),
  };
}
