// A neutral zone with hysteresis prevents noisy palm landmarks from repeatedly
// entering and leaving movement; release is immediate whenever tracking is lost.
export class PalmSteering {
  private xActive = false;
  private zActive = false;
  x = 0;
  z = 0;
  reset() { this.xActive = this.zActive = false; this.x = this.z = 0; }
  update(valid: boolean, x: number, z: number) {
    if (!valid || !Number.isFinite(x) || !Number.isFinite(z)) { this.reset(); return; }
    this.xActive = Math.abs(x) >= (this.xActive ? 0.065 : 0.095);
    this.zActive = Math.abs(z) >= (this.zActive ? 0.065 : 0.095);
    this.x = this.xActive ? Math.sign(x)*Math.min(1, Math.max(0, Math.abs(x)-0.065)/0.25) : 0;
    this.z = this.zActive ? Math.sign(z)*Math.min(1, Math.max(0, Math.abs(z)-0.065)/0.25) : 0;
  }
}
