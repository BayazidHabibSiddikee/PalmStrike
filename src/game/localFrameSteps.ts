/** Bound catch-up work after a stall or a suspended browser tab. */
export function localFrameSteps(rawDt: number, activeLocalPlay: boolean): { count: number; dt: number } {
  const elapsed = Number.isFinite(rawDt) ? Math.max(0.001, rawDt) : 1 / 60;
  if (!activeLocalPlay || elapsed > 0.25) return { count: 1, dt: Math.min(0.05, elapsed) };
  const duration = Math.min(0.15, elapsed);
  const count = Math.ceil(duration / 0.05);
  return { count, dt: duration / count };
}

/** Let presentation finish at low frame rates without advancing a suspended tab. */
export function transitionFrameSeconds(rawDt: number, visible: boolean): number {
  if (!visible) return 0;
  if (!Number.isFinite(rawDt) || rawDt <= 0 || rawDt > 2) return 0.05;
  return Math.min(0.5, rawDt);
}
