import type { GestureCalibration } from './types.ts';
export const DEFAULT_CALIBRATION: GestureCalibration = {
  punchVelocityThreshold: 0.56,
  depthThrustThreshold: 0.42,
  fistCurlThreshold: 1.07,
  palmOpenThreshold: 1.13,
};

export function clampCalibration(
  raw?: Partial<GestureCalibration>,
): GestureCalibration {
  const num = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(max, Math.max(min, v))
      : fallback;
  return {
    punchVelocityThreshold: num(
      raw?.punchVelocityThreshold,
      0.25,
      1.1,
      DEFAULT_CALIBRATION.punchVelocityThreshold,
    ),
    depthThrustThreshold: num(
      raw?.depthThrustThreshold,
      0.18,
      0.9,
      DEFAULT_CALIBRATION.depthThrustThreshold,
    ),
    fistCurlThreshold: num(
      raw?.fistCurlThreshold,
      0.85,
      1.35,
      DEFAULT_CALIBRATION.fistCurlThreshold,
    ),
    palmOpenThreshold: num(
      raw?.palmOpenThreshold,
      1.0,
      1.32,
      DEFAULT_CALIBRATION.palmOpenThreshold,
    ),
  };
}

