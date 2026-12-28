/** Browser boundary for the pure Blood/WASM resolution policy. */
export interface PixelRatioTarget {
  getPixelRatio(): number;
  setPixelRatio(value: number): void;
}
export interface RenderQualityEngine {
  quality_step(state: number, meanUs: number, tailUs: number): number;
  quality_tier(state: number): number;
}

const WINDOW_FRAMES = 60;
const SCALES = [1, 0.85, 0.7] as const;

export class RenderQualityGovernor {
  private samples: number[] = [];
  private state = 0;
  private tier = 0;
  private base: number;
  private expected: number;

  constructor(private readonly target: PixelRatioTarget, private readonly engine: RenderQualityEngine) {
    this.base = this.expected = target.getPixelRatio();
  }

  /** Explicit preset switch must reset even if its nominal DPR equals the current tier. */
  resetBase(): void {
    this.base = this.expected = this.target.getPixelRatio();
    this.tier = this.state = 0;
    this.samples.length = 0;
  }

  /** Called with actual wall-clock frame duration, not the clamped game dt. */
  sample(frameMs: number, active: boolean): void {
    if (!active || !Number.isFinite(frameMs) || frameMs <= 0 || frameMs > 250) {
      this.samples.length = 0;
      this.state = this.tier; // discard stale streaks, retain current quality
      return;
    }
    const current = this.target.getPixelRatio();
    if (!Number.isFinite(current) || current <= 0) return;
    // Context restoration or an external renderer setting takes precedence.
    if (Math.abs(current - this.expected) > 1e-6) {
      this.base = this.expected = current;
      this.state = this.tier = 0;
      this.samples.length = 0;
    }
    this.samples.push(frameMs);
    if (this.samples.length < WINDOW_FRAMES) return;
    const samples = this.samples;
    this.samples = [];
    const meanUs = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length * 1000);
    const sorted = samples.sort((a, b) => a - b);
    const tailUs = Math.round(sorted[Math.ceil(sorted.length * 0.9) - 1] * 1000);
    let state: number;
    let tier: number;
    try {
      state = this.engine.quality_step(this.state, meanUs, tailUs);
      tier = this.engine.quality_tier(state);
    } catch {
      // A runtime failure cannot break rendering or simulation.
      return;
    }
    if (!Number.isInteger(state) || state < 0 || state >= 128 ||
        !Number.isInteger(tier) || tier < 0 || tier >= SCALES.length) return;
    if (tier === this.tier) {
      this.state = state;
      return;
    }
    // Keep at least 0.75 DPR when the authored base is at least 0.75,
    // never raise above the base, never touch the geometry or simulation.
    const next = Math.min(this.base, Math.max(0.75, this.base * SCALES[tier]));
    try {
      if (Math.abs(next - current) > 1e-6) this.target.setPixelRatio(next);
    } catch {
      this.state = this.tier;
      return;
    }
    this.state = state;
    this.tier = tier;
    this.expected = next;
  }
}

export async function loadRenderQualityGovernor(
  target: PixelRatioTarget,
): Promise<RenderQualityGovernor | null> {
  try {
    // Bundled, same-origin, zero imports. No model/service/network dependency.
    const response = await fetch(new URL('./render-quality.wasm', import.meta.url));
    if (!response.ok) return null;
    const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), {});
    const e = instance.exports;
    if (typeof e.__wasm_call_ctors === 'function') e.__wasm_call_ctors();
    if (typeof e.quality_step !== 'function' || typeof e.quality_tier !== 'function') return null;
    return new RenderQualityGovernor(target, {
      quality_step: (state, meanUs, tailUs) => Number((e.quality_step as CallableFunction)(state, meanUs, tailUs)),
      quality_tier: (state) => Number((e.quality_tier as CallableFunction)(state)),
    });
  } catch {
    return null; // existing fixed-resolution renderer stays usable
  }
}
