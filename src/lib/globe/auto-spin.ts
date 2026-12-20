export const SPIN_RESUME_MS = 10_000;

export interface SpinState {
  pausedAt: number | null;
  held: boolean;
}

export const initialSpin = (): SpinState => ({ pausedAt: null, held: false });
export const spinInteracted = (s: SpinState, now: number): SpinState => ({ ...s, pausedAt: now });
export const spinHold = (s: SpinState, held: boolean, now: number): SpinState => ({ pausedAt: held ? s.pausedAt : now, held });

export function spinRunning(s: SpinState, now: number, reducedMotion: boolean): boolean {
  if (reducedMotion || s.held) return false;
  return s.pausedAt === null || now - s.pausedAt >= SPIN_RESUME_MS;
}
