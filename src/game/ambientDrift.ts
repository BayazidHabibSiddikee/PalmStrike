/** Integrate the horizontal breeze over a frame, independent of substeps. */
export function ambientDriftOffset(time: number, dt: number, phase: number, falling: boolean): number {
  const start = time - dt;
  return falling
    ? (Math.cos(start + phase) - Math.cos(time + phase)) * 0.6
    : (Math.sin(time * 1.4 + phase) - Math.sin(start * 1.4 + phase)) * (0.35 / 1.4);
}
