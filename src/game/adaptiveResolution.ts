/** Hysteresis keeps resolution stable while responding to sustained frame pressure. */
export class AdaptiveResolution {
  private elapsed = 0;
  private frames = 0;
  private healthyWindows = 0;
  private scale = 1;

  reset(): void {
    this.elapsed = 0;
    this.frames = 0;
    this.healthyWindows = 0;
    this.scale = 1;
  }

  update(frameMs: number, visible: boolean): number | null {
    if (!visible || !Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 1000) {
      this.elapsed = 0;
      this.frames = 0;
      this.healthyWindows = 0;
      return null;
    }
    this.elapsed += frameMs;
    this.frames++;
    if (this.elapsed < 3000) return null;
    const mean = this.elapsed / this.frames;
    this.elapsed = 0;
    this.frames = 0;
    const previous = this.scale;
    if (mean > 23) {
      this.scale = Math.max(0.65, this.scale - 0.15);
      this.healthyWindows = 0;
    } else if (mean < 17.5) {
      if (++this.healthyWindows >= 4) {
        this.scale = Math.min(1, this.scale + 0.1);
        this.healthyWindows = 0;
      }
    } else {
      this.healthyWindows = 0;
    }
    return this.scale === previous ? null : this.scale;
  }
}
