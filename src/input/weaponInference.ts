export const MARKERLESS_WEAPON_CLASSES = ['chevalier_sword', 'soulsucker_sword'] as const;
export type MarkerlessWeaponClass = typeof MARKERLESS_WEAPON_CLASSES[number];

/** Model output uses normalized top-left image coordinates and is never combat authority. */
export interface WeaponDetection {
  classId: MarkerlessWeaponClass;
  score: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WeaponInferenceModel<Frame> {
  readonly modelId: string;
  detect(frame: Frame, signal: AbortSignal): Promise<readonly unknown[]>;
  dispose(): void | Promise<void>;
}

export interface WeaponInferenceProvider<Frame> {
  load(signal: AbortSignal): Promise<WeaponInferenceModel<Frame>>;
}

export type WeaponInferenceState = 'idle' | 'loading' | 'ready' | 'unavailable' | 'disposed';
export type WeaponInferenceSource = 'markerless-candidates' | 'printed-marker-fallback';

export interface WeaponInferenceResult<Marker> {
  source: WeaponInferenceSource;
  state: WeaponInferenceState;
  detections: readonly WeaponDetection[];
  markerFallback: readonly Marker[];
  latencyMs: number | null;
  reason?: string;
}

export interface WeaponInferenceOptions {
  minimumScore?: number;
  maximumDetections?: number;
  loadTimeoutMs?: number;
  inferenceTimeoutMs?: number;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function parseDetection(value: unknown): WeaponDetection | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (!(MARKERLESS_WEAPON_CLASSES as readonly unknown[]).includes(item.classId) ||
      !finite(item.score) || !finite(item.x) || !finite(item.y) || !finite(item.width) || !finite(item.height) ||
      item.score < 0 || item.score > 1 || item.x < 0 || item.y < 0 || item.width <= 0 || item.height <= 0 ||
      item.x + item.width > 1 || item.y + item.height > 1) return null;
  return { classId: item.classId as MarkerlessWeaponClass, score: item.score, x: item.x, y: item.y,
    width: item.width, height: item.height };
}

function boundedTimeout(value: number | undefined, fallback: number, maximum: number): number {
  const selected = value ?? fallback;
  if (!Number.isFinite(selected) || selected < 1 || selected > maximum) throw new RangeError('Invalid weapon inference timeout or limit.');
  return selected;
}

/**
 * Optional, model-agnostic browser inference boundary. Model detections remain candidates;
 * callers keep printed-marker equipment authoritative until a model passes held-out review.
 */
export class OptionalWeaponInference<Frame, Marker = never> {
  private model: WeaponInferenceModel<Frame> | null = null;
  private stateValue: WeaponInferenceState = 'idle';
  private loadPromise: Promise<boolean> | null = null;
  private controller: AbortController | null = null;
  private generation = 0;
  private inferencePending = false;
  private readonly minimumScore: number;
  private readonly maximumDetections: number;
  private readonly loadTimeoutMs: number;
  private readonly inferenceTimeoutMs: number;

  constructor(private readonly provider: WeaponInferenceProvider<Frame>, options: WeaponInferenceOptions = {}) {
    this.minimumScore = options.minimumScore ?? 0.55;
    if (!Number.isFinite(this.minimumScore) || this.minimumScore < 0 || this.minimumScore > 1) throw new RangeError('Invalid weapon detection score threshold.');
    const maximum = options.maximumDetections ?? 8;
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 64) throw new RangeError('Invalid weapon detection count limit.');
    this.maximumDetections = maximum;
    this.loadTimeoutMs = boundedTimeout(options.loadTimeoutMs, 10_000, 60_000);
    this.inferenceTimeoutMs = boundedTimeout(options.inferenceTimeoutMs, 100, 5_000);
  }

  get state(): WeaponInferenceState { return this.stateValue; }

  private async withTimeout<T>(operation: (signal: AbortSignal) => Promise<T>, timeoutMs: number,
    disposeLate?: (value: T) => void | Promise<void>): Promise<T> {
    const controller = new AbortController();
    this.controller = controller;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    let abortHandler: (() => void) | undefined;
    const aborted = new Promise<never>((_, reject) => {
      abortHandler = () => reject(controller.signal.reason ?? new Error('Weapon inference aborted.'));
      controller.signal.addEventListener('abort', abortHandler, { once: true });
    });
    try {
      return await Promise.race([
        operation(controller.signal).then(value => {
          if (settled) void Promise.resolve(disposeLate?.(value)).catch(() => {});
          return value;
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort(new Error('Weapon inference timed out.'));
            reject(new Error('Weapon inference timed out.'));
          }, timeoutMs);
        }),
        aborted,
      ]);
    } finally {
      settled = true;
      if (abortHandler) controller.signal.removeEventListener('abort', abortHandler);
      if (timer !== undefined) clearTimeout(timer);
      if (this.controller === controller) this.controller = null;
    }
  }

  private async ensureLoaded(): Promise<boolean> {
    if (this.stateValue === 'disposed' || this.stateValue === 'unavailable') return false;
    if (this.model) return true;
    if (this.loadPromise) return this.loadPromise;
    const generation = this.generation;
    this.stateValue = 'loading';
    this.loadPromise = this.withTimeout(signal => this.provider.load(signal), this.loadTimeoutMs,
      model => model?.dispose?.()).then(async model => {
      if (!model || typeof model.modelId !== 'string' || model.modelId.trim().length === 0 || typeof model.detect !== 'function' || typeof model.dispose !== 'function') {
        await model?.dispose?.();
        throw new Error('Weapon model provider returned an invalid model.');
      }
      if (generation !== this.generation || this.stateValue === 'disposed') {
        await model.dispose();
        return false;
      }
      this.model = model;
      this.stateValue = 'ready';
      return true;
    }).catch(() => {
      if (generation === this.generation && this.stateValue !== 'disposed') this.stateValue = 'unavailable';
      return false;
    }).finally(() => {
      if (generation === this.generation) this.loadPromise = null;
    });
    return this.loadPromise;
  }

  async detect(frame: Frame, markerFallback: readonly Marker[] = []): Promise<WeaponInferenceResult<Marker>> {
    if (this.inferencePending) return { source: 'printed-marker-fallback', state: this.stateValue, detections: [], markerFallback,
      latencyMs: null, reason: 'A previous weapon inference frame is still being processed.' };
    if (!await this.ensureLoaded() || !this.model) {
      return { source: 'printed-marker-fallback', state: this.stateValue, detections: [], markerFallback,
        reason: this.stateValue === 'disposed' ? 'Weapon inference was disposed.' : 'No validated markerless weapon model is available.' , latencyMs: null };
    }
    if (this.inferencePending) return { source: 'printed-marker-fallback', state: this.stateValue, detections: [], markerFallback,
      latencyMs: null, reason: 'A previous weapon inference frame is still being processed.' };
    const model = this.model;
    const generation = this.generation;
    const started = performance.now();
    this.inferencePending = true;
    try {
      const raw = await this.withTimeout(signal => model.detect(frame, signal), this.inferenceTimeoutMs);
      const latencyMs = performance.now() - started;
      if (generation !== this.generation || model !== this.model || this.stateValue !== 'ready') {
        return { source: 'printed-marker-fallback', state: this.stateValue, detections: [], markerFallback, latencyMs,
          reason: 'Weapon inference completed after its session ended.' };
      }
      const detections = raw.flatMap(value => {
        const parsed = parseDetection(value);
        return parsed && parsed.score >= this.minimumScore ? [parsed] : [];
      }).sort((a, b) => b.score - a.score || a.classId.localeCompare(b.classId) || a.x - b.x || a.y - b.y)
        .slice(0, this.maximumDetections);
      return { source: detections.length ? 'markerless-candidates' : 'printed-marker-fallback', state: this.stateValue,
        detections, markerFallback, latencyMs, ...(detections.length ? {} : { reason: 'No detection passed validation and confidence thresholds.' }) };
    } catch (error) {
      if (generation === this.generation && this.stateValue !== 'disposed') {
        this.stateValue = 'unavailable';
        const failedModel = this.model;
        this.model = null;
        try { await failedModel?.dispose(); } catch { /* Provider cleanup must not block marker fallback. */ }
      }
      return { source: 'printed-marker-fallback', state: this.stateValue, detections: [], markerFallback,
        latencyMs: performance.now() - started, reason: error instanceof Error ? error.message : 'Weapon inference failed.' };
    } finally {
      if (generation === this.generation) this.inferencePending = false;
    }
  }

  async dispose(): Promise<void> {
    if (this.stateValue === 'disposed') return;
    this.generation++;
    this.inferencePending = false;
    this.stateValue = 'disposed';
    this.controller?.abort(new Error('Weapon inference disposed.'));
    this.controller = null;
    const model = this.model;
    this.model = null;
    try { await model?.dispose(); } catch { /* Cleanup is best effort and remains idempotent. */ }
  }
}
