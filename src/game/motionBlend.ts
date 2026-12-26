import type { AnimationAction } from 'three';

/** Blend from the current weights when a transition interrupts another one. */
export class MotionBlend {
  private readonly weights = new Map<AnimationAction, number>();
  private readonly starts = new Map<AnimationAction, number>();
  private target: AnimationAction | null = null;
  private elapsed = 0;
  private duration = 0;

  setTarget(target: AnimationAction | null, duration: number): void {
    if (target === this.target) return;
    this.target = target;
    this.elapsed = 0;
    this.duration = Number.isFinite(duration) ? Math.max(0, duration) : 0;
    if (target && !this.weights.has(target)) this.weights.set(target, 0);
    this.starts.clear();
    for (const [action, weight] of this.weights) this.starts.set(action, weight);
  }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt < 0) return;
    this.elapsed = Math.min(this.duration, this.elapsed + dt);
    const fraction = this.duration ? this.elapsed / this.duration : 1;
    for (const [action, start] of this.starts) {
      const goal = action === this.target ? 1 : 0;
      const weight = start + (goal - start) * fraction;
      action.setEffectiveWeight(weight);
      this.weights.set(action, weight);
      if (fraction === 1 && action !== this.target) {
        action.stop();
        this.weights.delete(action);
      }
    }
    if (fraction === 1) this.starts.clear();
  }

  clear(): void {
    for (const action of this.weights.keys()) action.stop();
    this.weights.clear();
    this.starts.clear();
    this.target = null;
  }
}
