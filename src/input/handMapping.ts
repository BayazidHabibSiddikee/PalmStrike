import type { TrackedHandData } from '../types.ts';

export type AnatomicalHandSide = 'left' | 'right';

/**
 * The Tasks Hand Landmarker labels refer to the subject's hands for raw
 * camera frames. PalmStrike mirrors only the preview. Mirroring the input
 * itself would invert the labels.
 */
export function anatomicalSideFromMediaPipe(categoryName: string): AnatomicalHandSide {
  return categoryName.toLowerCase() === 'right' ? 'right' : 'left';
}

/** Resolve MediaPipe labels, retaining tracked identities if both labels briefly collapse to one. */
export function assignAnatomicalHandSides(
  labels: readonly string[],
  previewXs: readonly number[],
  previousPreviewX?: Partial<Record<AnatomicalHandSide, number>>,
  inputMirrored = false,
): AnatomicalHandSide[] {
  const sides = labels.map((label): AnatomicalHandSide => {
    const side = anatomicalSideFromMediaPipe(label);
    return inputMirrored ? (side === 'left' ? 'right' : 'left') : side;
  });
  if (sides.length !== 2 || sides[0] !== sides[1]) return sides;

  const leftX = previousPreviewX?.left;
  const rightX = previousPreviewX?.right;
  if (Number.isFinite(leftX) && Number.isFinite(rightX)) {
    const directCost = Math.abs(previewXs[0]! - leftX!) + Math.abs(previewXs[1]! - rightX!);
    const swappedCost = Math.abs(previewXs[1]! - leftX!) + Math.abs(previewXs[0]! - rightX!);
    // Both assignments are plausible when wrists overlap. Wait for a clear
    // frame instead of choosing the first detection as the anatomical left.
    if (Math.abs(directCost - swappedCost) < 0.08 || Math.min(directCost, swappedCost) > 0.24) return [];
    return directCost <= swappedCost ? ['left', 'right'] : ['right', 'left'];
  }

  // Screen position alone cannot identify a hand, especially with crossed arms.
  return [];
}

export interface VrmHandTarget {
  x: number;
  y: number;
  z: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

/** Convert mirrored preview coordinates to a bounded, anatomically fixed VRM target. */
export function trackedHandToVrmTarget(
  side: AnatomicalHandSide,
  hand: TrackedHandData,
): VrmHandTarget {
  const baseX = side === 'left' ? 0.16 : -0.17;
  const x = baseX + (0.5 - hand.position.x) * 0.55;
  const z = clamp(0.35 + hand.position.z * 0.9, 0.18, 0.72);
  // Allow a hand to cross the midline when it is forward of the torso.
  // Keep the same anatomical limb throughout the movement.
  const midlineLimit = 0.04 - 0.17 * clamp((z - 0.18) / 0.17, 0, 1);
  return {
    x: side === 'left' ? clamp(x, midlineLimit, 0.48) : clamp(x, -0.48, -midlineLimit),
    y: clamp(0.5 + (0.5 - hand.position.y) * 0.62, 0.12, 0.84),
    z,
  };
}
