import * as THREE from 'three';

/** Keep the lowest animated foot near its calibrated rest height. */
export class VrmGrounding {
  private readonly point = new THREE.Vector3();
  private readonly restHeights: number[] = [];
  private readonly baseY: number;
  private offset = 0;

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly space: THREE.Object3D,
    private readonly feet: readonly (THREE.Object3D | null)[],
  ) {
    this.baseY = scene.position.y;
    for (const foot of feet) {
      this.restHeights.push(foot ? this.height(foot) : NaN);
    }
  }

  private height(foot: THREE.Object3D): number {
    foot.getWorldPosition(this.point);
    return this.space.worldToLocal(this.point).y;
  }

  /** Restore the uncorrected scene before the next animation and IK pass. */
  resetScene(): void {
    this.scene.position.y = this.baseY;
  }

  apply(dt: number, grounded: boolean): void {
    let lowest = Infinity;
    if (grounded) {
      for (let i = 0; i < this.feet.length; i++) {
        const foot = this.feet[i];
        if (!foot || !Number.isFinite(this.restHeights[i])) continue;
        const delta = this.height(foot) - this.restHeights[i];
        if (Number.isFinite(delta)) lowest = Math.min(lowest, delta);
      }
    }
    // Limit corrections for unusual rigs and let airborne poses move freely.
    const target = Number.isFinite(lowest) ? Math.max(-0.12, Math.min(0.12, -lowest)) : 0;
    const blend = Number.isFinite(dt) && dt > 0 ? 1 - Math.exp(-14 * Math.min(dt, 0.1)) : 0;
    this.offset += (target - this.offset) * blend;
    this.scene.position.y = this.baseY + this.offset;
  }
}
