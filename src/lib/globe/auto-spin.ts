export interface SpinState {
  held: boolean;
}

export const initialSpin = (): SpinState => ({ held: false });
/** Clicks and drags do not stop the idle spin; the globe keeps turning. */
export const spinInteracted = (s: SpinState, _now: number): SpinState => s;
export const spinHold = (s: SpinState, held: boolean, _now: number): SpinState => {
  if (s.held === held) return s;
  return { held };
};

export function spinRunning(s: SpinState, _now: number, reducedMotion: boolean): boolean {
  return !reducedMotion && !s.held;
}
