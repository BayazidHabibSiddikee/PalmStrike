/** The same bounded tactical level drives AI decisions and the Arcade preview. */
export function tacticalLevelFor(arenaLevel: number, selectedSkill: number): number {
  return Math.max(0, Math.min(3, arenaLevel + selectedSkill - 1));
}
