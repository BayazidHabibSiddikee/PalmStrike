import type { TrainingChecklist } from '../types.ts';

const drills: ReadonlyArray<[keyof TrainingChecklist, string]> = [
  ['leftPunch', 'Move your left fist forward to jab.'],
  ['rightPunch', 'Move your right fist forward to cross.'],
  ['block', 'Show one open palm to block.'],
  ['strongGuard', 'Bring both hands together for a strong guard.'],
  ['special', 'Raise both fists to use your special.'],
];

const keyboardInstructions: Record<keyof TrainingChecklist, string> = {
  leftPunch: 'Press J to jab.',
  rightPunch: 'Press K to cross.',
  block: 'Hold L to block.',
  strongGuard: 'Hold G for a strong guard.',
  special: 'Press U to use your special.',
};

export function trainingGuide(checks: TrainingChecklist, chi: number, maxChi: number, keyboard = false) {
  const completed = drills.filter(([key]) => checks[key]).length;
  const next = drills.find(([key]) => !checks[key]);
  const instruction = !next ? 'All drills complete. Repeat them or return to the menu.'
    : next[0] === 'special' && chi < maxChi ? 'Land hits on the dummy to charge your special.'
      : keyboard ? keyboardInstructions[next[0]] : next[1];
  return { completed, total: drills.length, next: next?.[0] ?? null, instruction };
}
