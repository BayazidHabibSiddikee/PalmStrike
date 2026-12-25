export type RoundOutcome = 'p1' | 'p2' | 'draw';

/** Compare remaining health fractions for a local time-limit decision. */
export function roundTimeoutOutcome(p1Hp: number, p1Max: number, p2Hp: number, p2Max: number): RoundOutcome {
  const p1 = Math.max(0, Math.min(p1Max, p1Hp)) / Math.max(1, p1Max);
  const p2 = Math.max(0, Math.min(p2Max, p2Hp)) / Math.max(1, p2Max);
  if (Math.abs(p1 - p2) < 1e-9) return 'draw';
  return p1 > p2 ? 'p1' : 'p2';
}
