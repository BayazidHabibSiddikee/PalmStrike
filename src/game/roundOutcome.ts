export type RoundOutcome = 'p1' | 'p2' | 'draw';

export interface RoundScore {
  p1: number;
  p2: number;
}

export const FINAL_KO_SECONDS = 1.2;

/** The last knockout stays down. Ordinary rounds include a recovery pose. */
export function roundTransitionPose(remaining: number, final: boolean, timedOut = false) {
  if (timedOut) return { state: 'idle' as const, progress: 0 };
  if (final) {
    return { state: 'ko' as const, progress: Math.max(0, Math.min(1, 1 - remaining / FINAL_KO_SECONDS)) };
  }
  const standing = remaining <= 0.72;
  return {
    state: standing ? 'get_up' as const : 'ko' as const,
    progress: Math.max(0, Math.min(1, standing ? 1 - remaining / 0.72 : (1.75 - remaining) / 0.88)),
  };
}

/** Resolve one round without advancing the displayed round until its transition ends. */
export function resolveLocalRound(score: RoundScore, outcome: RoundOutcome, winsRequired: number) {
  const next = {
    p1: score.p1 + Number(outcome === 'p1'),
    p2: score.p2 + Number(outcome === 'p2'),
  };
  const matchWinner = outcome !== 'draw' && next[outcome] >= winsRequired ? outcome : null;
  return { score: next, matchWinner };
}

/** A drawn round is replayed with the same round number. */
export function nextLocalRoundNumber(round: number, outcome: RoundOutcome): number {
  return outcome === 'draw' ? round : round + 1;
}

/** Compare remaining health fractions for a local time-limit decision. */
export function roundTimeoutOutcome(p1Hp: number, p1Max: number, p2Hp: number, p2Max: number): RoundOutcome {
  const p1 = Math.max(0, Math.min(p1Max, p1Hp)) / Math.max(1, p1Max);
  const p2 = Math.max(0, Math.min(p2Max, p2Hp)) / Math.max(1, p2Max);
  if (Math.abs(p1 - p2) < 1e-9) return 'draw';
  return p1 > p2 ? 'p1' : 'p2';
}
