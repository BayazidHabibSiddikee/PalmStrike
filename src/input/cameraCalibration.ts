/** Camera intrinsics in pixels, for one specific capture resolution. */
export interface CameraCalibration {
  width: number; height: number;
  fx: number; fy: number; cx: number; cy: number;
  k1: number; k2: number; p1: number; p2: number; k3: number;
}

export interface CalibrationModelAssessment {
  usable: boolean;
  sampledPoints: number;
  failedPoints: number;
  maxRoundTripErrorPx: number | null;
  warnings: string[];
}

export function validCalibration(c: CameraCalibration): boolean {
  return [c.width,c.height,c.fx,c.fy,c.cx,c.cy,c.k1,c.k2,c.p1,c.p2,c.k3].every(Number.isFinite) && Number.isInteger(c.width) &&
    Number.isInteger(c.height) && c.width > 0 && c.height > 0 && c.fx > 0 && c.fy > 0;
}

/** Project a point in camera coordinates (+X right, +Y down, +Z forward). */
export function projectCameraPoint(c: CameraCalibration, x: number, y: number, z: number): { x: number; y: number } | null {
  if (!validCalibration(c) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || z <= 0) return null;
  const u = x / z, v = y / z, r2 = u * u + v * v;
  const radial = 1 + c.k1 * r2 + c.k2 * r2 * r2 + c.k3 * r2 * r2 * r2;
  const px = c.fx * (u * radial + 2 * c.p1 * u * v + c.p2 * (r2 + 2 * u * u)) + c.cx;
  const py = c.fy * (v * radial + c.p1 * (r2 + 2 * v * v) + 2 * c.p2 * u * v) + c.cy;
  return Number.isFinite(px) && Number.isFinite(py) ? { x: px, y: py } : null;
}

/** Iteratively invert distortion; reject points that fail to converge. */
export function cameraRay(c: CameraCalibration, px: number, py: number): { x: number; y: number; z: number } | null {
  if (!validCalibration(c) || !Number.isFinite(px) || !Number.isFinite(py)) return null;
  const targetX = (px - c.cx) / c.fx, targetY = (py - c.cy) / c.fy;
  let x = targetX, y = targetY;
  for (let i = 0; i < 20; i++) {
    const p = projectCameraPoint(c, x, y, 1);
    if (!p) return null;
    const dx = (px - p.x) / c.fx, dy = (py - p.y) / c.fy;
    x += dx; y += dy;
    if (Math.hypot(dx * c.fx, dy * c.fy) < 0.001) return { x, y, z: 1 };
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 10 || Math.abs(y) > 10) return null;
  }
  return null;
}

/** Check that distortion inversion remains finite across the calibrated image. */
export function assessCalibrationModel(c: CameraCalibration, gridSize = 7): CalibrationModelAssessment {
  const warnings: string[] = [];
  if (!validCalibration(c)) return { usable: false, sampledPoints: 0, failedPoints: 0, maxRoundTripErrorPx: null,
    warnings: ['Calibration fields are missing or non-finite.'] };
  if (!Number.isInteger(gridSize) || gridSize < 3 || gridSize > 31) throw new Error('Calibration assessment grid must be an integer from 3 to 31.');
  const maxDimension = Math.max(c.width, c.height);
  if (c.fx < maxDimension * 0.05 || c.fx > maxDimension * 20 || c.fy < maxDimension * 0.05 || c.fy > maxDimension * 20) {
    warnings.push('Focal length is outside the supported sanity range for this image size.');
  }
  if (c.cx < -c.width || c.cx > c.width * 2 || c.cy < -c.height || c.cy > c.height * 2) {
    warnings.push('Principal point is far outside the image bounds.');
  }
  let sampledPoints = 0, failedPoints = 0, maxRoundTripErrorPx = 0;
  for (let y = 0; y < gridSize; y++) for (let x = 0; x < gridSize; x++) {
    const px = (x / (gridSize - 1)) * c.width, py = (y / (gridSize - 1)) * c.height;
    sampledPoints++;
    const ray = cameraRay(c, px, py), projected = ray && projectCameraPoint(c, ray.x, ray.y, ray.z);
    if (!projected) { failedPoints++; continue; }
    const error = Math.hypot(projected.x - px, projected.y - py);
    if (!Number.isFinite(error) || error > 0.05) failedPoints++;
    else maxRoundTripErrorPx = Math.max(maxRoundTripErrorPx, error);
  }
  if (failedPoints) warnings.push(`Distortion inversion failed at ${failedPoints} of ${sampledPoints} image samples.`);
  return { usable: warnings.length === 0, sampledPoints, failedPoints,
    maxRoundTripErrorPx: sampledPoints === failedPoints ? null : maxRoundTripErrorPx, warnings };
}
