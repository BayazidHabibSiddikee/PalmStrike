// Each actor owns a cadence so nearby fighters do not step in unison.
export class FootstepCadence {
  private phase = 0;

  update(dt: number, speed: number, walking: boolean): boolean {
    if (!walking || !Number.isFinite(speed) || speed < 0.12) {
      this.phase = 0;
      return false;
    }
    if (!Number.isFinite(dt) || dt <= 0) return false;
    this.phase += Math.min(dt, 0.1) * (1.5 + Math.min(speed, 1.2) * 1.8);
    if (this.phase < 1) return false;
    this.phase %= 1;
    return true;
  }

  reset(): void { this.phase = 0; }
}
