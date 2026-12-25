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
    const targetX = magnitude > 0.05 ? x / magnitude : 0;
    const targetZ = magnitude > 0.05 ? z / magnitude : 1;
    const blend = 1 - Math.exp(-12 * step);
    this.forward += (targetZ - this.forward) * blend;
    this.lateral += (targetX - this.lateral) * blend;
    const targetWeight = walking && Number.isFinite(speed) ? Math.max(0, Math.min(1, speed)) : 0;
    this.weight += (targetWeight - this.weight) * blend;
    this.phase = (this.phase + step * (7 + 4 * Math.max(0, Math.min(1, speed || 0)))) % (Math.PI * 2);
    this.swing = Math.sin(this.phase) * this.weight;
    const lift = Math.cos(this.phase) * this.weight;
    this.liftLeft = Math.max(0, lift);
    this.liftRight = Math.max(0, -lift);
  }
}
