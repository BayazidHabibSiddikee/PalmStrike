/** The simulation resolves an unarmed strike at this normalized time. */
export const STRIKE_CONTACT_PHASE = 0.36;

function smoothstep(value: number): number {
  return value * value * (3 - 2 * value);
}

/** A short anticipation, quick extension, brief contact and gradual recovery. */
export function strikePoseAmount(progress: number): number {
  const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  if (p === 0 || p === 1) return 0;
  const windupEnd = 0.12;
  const contactEnd = 0.42;
  if (p < windupEnd) return -0.18 * Math.sin(Math.PI * p / windupEnd) ** 2;
  if (p < STRIKE_CONTACT_PHASE) return smoothstep((p - windupEnd) / (STRIKE_CONTACT_PHASE - windupEnd));
  if (p <= contactEnd) return 1;
  return 1 - smoothstep((p - contactEnd) / (1 - contactEnd));
}
