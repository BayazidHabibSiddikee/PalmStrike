/** Bound catch-up work after a stall or a suspended browser tab. */
export function localFrameSteps(rawDt: number, activeLocalPlay: boolean): { count: number; dt: number } {
  const elapsed = Number.isFinite(rawDt) ? Math.max(0.001, rawDt) : 1 / 60;
  if (!activeLocalPlay || elapsed > 0.25) return { count: 1, dt: Math.min(0.05, elapsed) };
  const duration = Math.min(0.15, elapsed);
  const count = Math.ceil(duration / 0.05);
  return { count, dt: duration / count };
}
