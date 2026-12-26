export type VisualComfort = 'system' | 'reduced';
const KEY = 'palmstrike_visual_comfort_v1';

export function readVisualComfort(): VisualComfort {
  try { return localStorage.getItem(KEY) === 'reduced' ? 'reduced' : 'system'; }
  catch { return 'system'; }
}

export function saveVisualComfort(value: VisualComfort): void {
  try { localStorage.setItem(KEY, value); } catch { /* The session preference still applies. */ }
}

export function reduceVisuals(value: VisualComfort, systemReduced: boolean): boolean {
  return value === 'reduced' || systemReduced;
}
