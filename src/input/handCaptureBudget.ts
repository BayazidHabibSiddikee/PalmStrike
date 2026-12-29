/** Keep a detailed whole camera frame when the device can process it.
 * Drop resolution before allowing a backlog; the independent freshness limit
 * still rejects late gestures. Slow samples lower quality quickly, while a
 * long run of fast samples raises it cautiously to avoid oscillation. */
export class HandCaptureBudget {
  private readonly levels = [640, 480, 320] as const;
  private index = 0;
  private slow = 0;
  private fast = 0;
  get maxEdge(): number { return this.levels[this.index]; }
  reset(): void { this.index = this.slow = this.fast = 0; }
  /** Restart a stalled pipeline at its lightest full-frame input size. */
  reduceForRecovery(): void { this.index = this.levels.length - 1; this.slow = this.fast = 0; }
  observe(ageMs: number): void {
    if (!Number.isFinite(ageMs) || ageMs < 0) return;
    // Target a useful input cadence, not merely a result younger than the
    // 400ms rejection limit. At 250ms plus scheduling overhead two frames
    // can exceed the useful gesture cadence before the 400ms freshness cutoff.
    if (ageMs >= 180) {
      this.fast = 0;
      if (++this.slow >= 2 || ageMs > 400) {
        this.index = Math.min(this.index + 1, this.levels.length - 1);
        this.slow = 0;
      }
    } else if (ageMs <= 110) {
      this.slow = 0;
      if (++this.fast >= 45) {
        this.index = Math.max(0, this.index - 1);
        this.fast = 0;
      }
    } else {
      this.slow = this.fast = 0;
    }
  }
}
