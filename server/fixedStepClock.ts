/** Fixed simulation steps driven by a monotonic clock, with bounded stall recovery. */
export class FixedStepClock {
  private remainderMs = 0;

  constructor(private lastMs: number, private readonly stepMs = 50, private readonly maxSteps = 5) {}

  advance(nowMs: number): number {
    if (!Number.isFinite(nowMs) || nowMs < this.lastMs) return 0;
    this.remainderMs += nowMs - this.lastMs;
    this.lastMs = nowMs;
    const available = Math.floor(this.remainderMs / this.stepMs);
    const steps = Math.min(available, this.maxSteps);
    // Discard overdue whole steps after a long stall to avoid a catch-up spiral.
    this.remainderMs -= available * this.stepMs;
    return steps;
  }
}
