export interface CalibrationErrorReport {
  kind: 'fit' | 'held-out';
  rmsPixels: number;
  medianRmsPixels: number;
  p95RmsPixels: number;
  maxRmsPixels: number;
  thresholdPixels: number | null;
  maxViewThresholdPixels: number | null;
  passed: boolean | null;
  sourceOverlapCheck: 'verified' | 'unavailable for legacy calibration profile' | null;
  perViewRmsPixels: number[];
  warnings: string[];
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function percentile(sorted: readonly number[], fraction: number): number {
  if (!sorted.length) return 0;
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index), upper = Math.ceil(index);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

/** Validate and normalize the JSON emitted by calibrate-camera.py or its held-out evaluator. */
export function readCalibrationErrorReport(value: unknown): CalibrationErrorReport {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Report must be a JSON object.');
  const data = value as Record<string, unknown>;
  const perView = data.perViewRmsPixels;
  if (!Array.isArray(perView) || perView.length < 1 || perView.length > 200 || !perView.every(finiteNonNegative)) {
    throw new Error('Report must contain 1–200 finite, non-negative per-view RMS values.');
  }
  if (!finiteNonNegative(data.rmsPixels)) throw new Error('Report must contain a finite, non-negative aggregate RMS.');
  const sorted = [...perView].sort((a, b) => a - b);
  const heldOut = typeof data.passed === 'boolean' && finiteNonNegative(data.thresholdPixels);
  if (data.passed !== undefined && !heldOut) throw new Error('Held-out report threshold and pass state are invalid.');
  if (data.thresholdPixels !== undefined && !heldOut) throw new Error('Report threshold is invalid.');
  if (data.maxViewThresholdPixels !== undefined && (!heldOut || !finiteNonNegative(data.maxViewThresholdPixels) || data.maxViewThresholdPixels <= 0)) {
    throw new Error('Report per-view threshold is invalid.');
  }
  const sourceOverlapCheck = data.sourceOverlapCheck;
  if (sourceOverlapCheck !== undefined && sourceOverlapCheck !== 'verified' &&
      sourceOverlapCheck !== 'unavailable for legacy calibration profile') {
    throw new Error('Report source-overlap status is invalid.');
  }
  const warnings = data.warnings === undefined ? [] : data.warnings;
  if (!Array.isArray(warnings) || warnings.length > 100 || !warnings.every(item => typeof item === 'string' && item.length <= 500)) {
    throw new Error('Report warnings are malformed.');
  }
  return {
    kind: heldOut ? 'held-out' : 'fit',
    rmsPixels: data.rmsPixels,
    medianRmsPixels: finiteNonNegative(data.medianRmsPixels) ? data.medianRmsPixels : percentile(sorted, 0.5),
    p95RmsPixels: finiteNonNegative(data.p95RmsPixels) ? data.p95RmsPixels : percentile(sorted, 0.95),
    maxRmsPixels: finiteNonNegative(data.maxRmsPixels) ? data.maxRmsPixels : sorted[sorted.length - 1],
    thresholdPixels: heldOut ? data.thresholdPixels as number : null,
    maxViewThresholdPixels: heldOut && finiteNonNegative(data.maxViewThresholdPixels) ? data.maxViewThresholdPixels : null,
    passed: heldOut ? data.passed as boolean : null,
    sourceOverlapCheck: sourceOverlapCheck === undefined ? null : sourceOverlapCheck,
    perViewRmsPixels: [...perView],
    warnings: [...warnings] as string[],
  };
}
