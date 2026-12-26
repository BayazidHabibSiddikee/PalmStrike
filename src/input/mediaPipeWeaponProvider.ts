import type { ImageSource } from '@mediapipe/tasks-vision';
import type { WeaponDetection, WeaponInferenceModel, WeaponInferenceProvider } from './weaponInference.ts';

export interface MediaPipeWeaponFrame {
  image: ImageSource;
  width: number;
  height: number;
  timestampMs: number;
}

export interface MediaPipeWeaponProviderOptions {
  modelId: string;
  modelAssetPath: string;
  wasmAssetPath: string;
  scoreThreshold?: number;
  maximumResults?: number;
}

interface MediaPipeCategory { categoryName?: unknown; score?: unknown }
interface MediaPipeRawDetection {
  categories?: readonly MediaPipeCategory[];
  boundingBox?: { originX?: unknown; originY?: unknown; width?: unknown; height?: unknown };
}

/** Convert pixel-space MediaPipe detections into bounded normalized weapon candidates. */
export function mapMediaPipeWeaponDetections(
  detections: readonly MediaPipeRawDetection[], width: number, height: number,
): WeaponDetection[] {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return [];
  const result: WeaponDetection[] = [];
  for (const detection of detections) {
    const box = detection.boundingBox;
    const category = detection.categories?.[0];
    if (!box || (category?.categoryName !== 'chevalier_sword' && category?.categoryName !== 'soulsucker_sword') ||
        typeof category.score !== 'number' || !Number.isFinite(category.score) ||
        ![box.originX, box.originY, box.width, box.height].every(value => typeof value === 'number' && Number.isFinite(value))) continue;
    const left = Math.max(0, box.originX as number), top = Math.max(0, box.originY as number);
    const right = Math.min(width, (box.originX as number) + (box.width as number));
    const bottom = Math.min(height, (box.originY as number) + (box.height as number));
    if (right <= left || bottom <= top) continue;
    result.push({ classId: category.categoryName, score: category.score, x: left / width, y: top / height,
      width: (right - left) / width, height: (bottom - top) / height });
  }
  return result;
}

export function resolveSameOriginModelAsset(path: string, currentHref: string): string {
  if (typeof path !== 'string' || path.trim().length === 0) throw new Error('Weapon model and WASM paths must be non-empty.');
  const base = new URL(currentHref);
  const url = new URL(path, base);
  if (url.origin !== base.origin || url.protocol !== base.protocol || url.username || url.password || url.search || url.hash) {
    throw new Error('Weapon model and WASM assets must be same-origin static files.');
  }
  return url.href;
}

function localAssetUrl(path: string): string {
  if (typeof window === 'undefined') throw new Error('MediaPipe weapon inference is available only in a browser.');
  return resolveSameOriginModelAsset(path, window.location.href);
}

function validOptions(options: MediaPipeWeaponProviderOptions): Required<MediaPipeWeaponProviderOptions> {
  if (!options.modelId.trim() || !Number.isFinite(options.scoreThreshold ?? 0.55) ||
      (options.scoreThreshold ?? 0.55) < 0 || (options.scoreThreshold ?? 0.55) > 1 ||
      !Number.isInteger(options.maximumResults ?? 8) || (options.maximumResults ?? 8) < 1 || (options.maximumResults ?? 8) > 64) {
    throw new RangeError('Invalid MediaPipe weapon detector configuration.');
  }
  return { ...options, scoreThreshold: options.scoreThreshold ?? 0.55, maximumResults: options.maximumResults ?? 8 };
}

/**
 * Creates an opt-in MediaPipe ObjectDetector provider for a future custom sword model.
 * No model is bundled and this provider is not enabled by the game until a reviewed model exists.
 */
export function createMediaPipeWeaponProvider(
  inputOptions: MediaPipeWeaponProviderOptions,
): WeaponInferenceProvider<MediaPipeWeaponFrame> {
  const options = validOptions(inputOptions);
  return {
    async load(signal): Promise<WeaponInferenceModel<MediaPipeWeaponFrame>> {
      if (signal.aborted) throw signal.reason ?? new Error('Weapon detector load canceled.');
      const [{ FilesetResolver, ObjectDetector }] = await Promise.all([import('@mediapipe/tasks-vision')]);
      if (signal.aborted) throw signal.reason ?? new Error('Weapon detector load canceled.');
      const wasm = await FilesetResolver.forVisionTasks(localAssetUrl(options.wasmAssetPath));
      if (signal.aborted) throw signal.reason ?? new Error('Weapon detector load canceled.');
      const modelAssetPath = localAssetUrl(options.modelAssetPath);
      const base = { baseOptions: { modelAssetPath, delegate: 'GPU' as const }, runningMode: 'VIDEO' as const,
        scoreThreshold: options.scoreThreshold, maxResults: options.maximumResults };
      let detector;
      try {
        detector = await ObjectDetector.createFromOptions(wasm, base);
      } catch (gpuError) {
        if (signal.aborted) throw signal.reason ?? gpuError;
        detector = await ObjectDetector.createFromOptions(wasm, { ...base, baseOptions: { ...base.baseOptions, delegate: 'CPU' } });
      }
      if (signal.aborted) { detector.close(); throw signal.reason ?? new Error('Weapon detector load canceled.'); }
      let lastTimestamp = -Infinity, closed = false;
      return {
        modelId: options.modelId,
        detect(frame, detectSignal) {
          if (detectSignal.aborted) throw detectSignal.reason ?? new Error('Weapon inference canceled.');
          if (closed || !Number.isFinite(frame.timestampMs) || frame.timestampMs <= lastTimestamp) return Promise.resolve([]);
          if (!Number.isFinite(frame.width) || !Number.isFinite(frame.height) || frame.width <= 0 || frame.height <= 0) return Promise.resolve([]);
          lastTimestamp = frame.timestampMs;
          const result = detector.detectForVideo(frame.image, frame.timestampMs);
          return Promise.resolve(mapMediaPipeWeaponDetections(result.detections, frame.width, frame.height));
        },
        dispose() { if (!closed) { closed = true; detector.close(); } },
      };
    },
  };
}
