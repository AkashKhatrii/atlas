"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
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
  const running = useCallback(() => spinRunning(state.current, performance.now(), reduced.current), []);
  const interacted = useCallback(() => {
    state.current = spinInteracted(state.current, performance.now());
  }, []);
  const hold = useCallback((held: boolean) => {
    state.current = spinHold(state.current, held, performance.now());
  }, []);
  return useMemo(() => ({ running, interacted, hold }), [running, interacted, hold]);
}
