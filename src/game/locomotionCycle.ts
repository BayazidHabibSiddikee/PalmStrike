/** Continuous gait phase and direction for procedural locomotion fallbacks. */
export class LocomotionCycle {
  private phase: number;
  constructor(phase = 0) { this.phase = Number.isFinite(phase) ? phase : 0; }
  public forward = 1;
  public lateral = 0;
  public weight = 0;
  public swing = 0;
  public liftLeft = 0;
  public liftRight = 0;

  update(dt: number, speed: number, x: number, z: number, walking: boolean): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(dt, 0.1);
    if (!Number.isFinite(x) || !Number.isFinite(z)) { x = 0; z = 0; }
    if (!Number.isFinite(speed)) speed = 0;
    const magnitude = Math.hypot(x, z);
    const moving = walking && Number.isFinite(speed) && speed > 0.05 && magnitude > 0.05;
    // Retain the last travel direction while the stride fades to rest.
    const targetX = moving ? x / magnitude : this.lateral;
    const targetZ = moving ? z / magnitude : this.forward;
    const blend = 1 - Math.exp(-12 * step);
    this.forward += (targetZ - this.forward) * blend;
    this.lateral += (targetX - this.lateral) * blend;
    const targetWeight = walking && Number.isFinite(speed) ? Math.max(0, Math.min(1, speed)) : 0;
    // Integrate the smoothed cadence over the step to keep phase stable across frame rates.
    const weightIntegral = targetWeight * step + (this.weight - targetWeight) * blend / 12;
    this.weight += (targetWeight - this.weight) * blend;
    this.phase = (this.phase + 7 * step + 4 * weightIntegral) % (Math.PI * 2);
    this.swing = Math.sin(this.phase) * this.weight;
    const lift = Math.cos(this.phase) * this.weight;
    this.liftLeft = Math.max(0, lift);
    this.liftRight = Math.max(0, -lift);
  }
}
