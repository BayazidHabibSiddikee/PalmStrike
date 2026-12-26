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
  const expectedRms=Math.sqrt(perView.reduce((sum,error)=>sum+error*error,0)/perView.length);
  const expectedMedian=percentile(sorted,0.5),expectedP95=percentile(sorted,0.95),expectedMaximum=sorted[sorted.length-1];
  const agrees=(actual:number,expected:number)=>Math.abs(actual-expected)<=Math.max(0.001,expected*0.005);
  if(!agrees(data.rmsPixels,expectedRms))throw new Error('Aggregate RMS does not agree with the per-view errors.');
  if(data.views!==undefined&&(!Number.isInteger(data.views)||data.views!==perView.length))throw new Error('Report view count does not agree with the per-view errors.');
  for(const [key,expected] of [['medianRmsPixels',expectedMedian],['p95RmsPixels',expectedP95],['maxRmsPixels',expectedMaximum]] as const){
    if(data[key]!==undefined&&(!finiteNonNegative(data[key])||!agrees(data[key],expected)))throw new Error(`${key} does not agree with the per-view errors.`);
  }
  const heldOut = typeof data.passed === 'boolean' && finiteNonNegative(data.thresholdPixels);
  if (data.passed !== undefined && !heldOut) throw new Error('Held-out report threshold and pass state are invalid.');
  if (data.thresholdPixels !== undefined && !heldOut) throw new Error('Report threshold is invalid.');
  if(heldOut&&Number(data.thresholdPixels)<=0)throw new Error('Held-out RMS threshold must be positive.');
  if (data.maxViewThresholdPixels !== undefined && (!heldOut || !finiteNonNegative(data.maxViewThresholdPixels) || data.maxViewThresholdPixels <= 0)) {
    throw new Error('Report per-view threshold is invalid.');
  }
  if(heldOut){
    const shouldPass=expectedRms<=Number(data.thresholdPixels) && (data.maxViewThresholdPixels===undefined||expectedMaximum<=Number(data.maxViewThresholdPixels));
    if(data.passed!==shouldPass)throw new Error('Held-out pass state does not agree with its errors and thresholds.');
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
    medianRmsPixels: finiteNonNegative(data.medianRmsPixels) ? data.medianRmsPixels : expectedMedian,
    p95RmsPixels: finiteNonNegative(data.p95RmsPixels) ? data.p95RmsPixels : expectedP95,
    maxRmsPixels: finiteNonNegative(data.maxRmsPixels) ? data.maxRmsPixels : expectedMaximum,
    thresholdPixels: heldOut ? data.thresholdPixels as number : null,
    maxViewThresholdPixels: heldOut && finiteNonNegative(data.maxViewThresholdPixels) ? data.maxViewThresholdPixels : null,
    passed: heldOut ? data.passed as boolean : null,
    sourceOverlapCheck: sourceOverlapCheck === undefined ? null : sourceOverlapCheck,
    perViewRmsPixels: [...perView],
    warnings: [...warnings] as string[],
  };
}
