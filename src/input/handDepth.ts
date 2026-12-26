import type { AnatomicalHandSide } from './handMapping.ts';

interface Landmark { x: number; y: number; z: number }

/**
 * Estimate changes in distance from the camera using the palm's apparent size.
 * MediaPipe's landmark z is relative to the wrist and cannot measure translation
 * toward the camera on its own. This is a relative estimate, not metric depth.
 */
export class HandDepth {
  private readonly reference: Partial<Record<AnatomicalHandSide, number>> = {};

  reset(): void {
    delete this.reference.left;
    delete this.reference.right;
  }

  sample(side: AnatomicalHandSide, landmarks: readonly Landmark[], aspect: number, trusted = true): number {
    if (!Number.isFinite(aspect) || aspect <= 0) return 0;
    const distance = (a: number, b: number) => {
      const p = landmarks[a], q = landmarks[b];
      if (!p || !q) return NaN;
      return Math.hypot(p.x - q.x, (p.y - q.y) / aspect, p.z - q.z);
    };
    // Width and length use stable palm joints and avoid finger articulation.
    const scale = Math.sqrt(distance(0, 9) * distance(5, 17));
    if (!Number.isFinite(scale) || scale < 0.01) return 0;
    const baseline = this.reference[side];
    if (baseline === undefined) {
      if (trusted) this.reference[side] = scale;
      return 0;
    }
    // Bound the estimate when the palm turns edge-on or leaves the frame.
    return Math.max(-0.25, Math.min(0.25, Math.log(scale / baseline) * 0.35));
  }
}
