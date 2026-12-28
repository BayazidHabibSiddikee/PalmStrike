/** Local simulation countdown. Paused/hidden frames must not advance it. */
export const ROUND_COUNTDOWN_SECONDS = 3;
export function advanceRoundCountdown(remaining: number, dt: number): number {
  if (!Number.isFinite(remaining) || remaining <= 0) return 0;
  const next = remaining - (Number.isFinite(dt) ? Math.max(0, dt) : 0);
  return next > 1e-6 ? next : 0;
}
export function countdownLabel(remaining: number): string {
  return Number.isFinite(remaining) && remaining > 0 ? String(Math.min(3, Math.ceil(remaining - 1e-8))) : '';
}
