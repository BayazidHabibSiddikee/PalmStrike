/** Camera intrinsics in pixels, for one specific capture resolution. */
export interface CameraCalibration {
  width: number; height: number;
  fx: number; fy: number; cx: number; cy: number;
  k1: number; k2: number; p1: number; p2: number; k3: number;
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
