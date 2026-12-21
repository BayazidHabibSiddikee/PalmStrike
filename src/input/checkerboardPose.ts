import { estimatePlanarPose, type PlanarPose } from './planarPose.ts';
import type { CameraCalibration } from './cameraCalibration.ts';

export interface CheckerboardCorner { x: number; y: number; u: number; v: number }
export interface CheckerboardPoseResult { pose: PlanarPose; tiltDegrees: number }

/** Estimate metric board pose from a 3×3 spread of detected grid corners. */
export function estimateCheckerboardPose(
  calibration: CameraCalibration,
  corners: readonly CheckerboardCorner[],
  columns: number,
  rows: number,
  squareMillimetres: number,
  sourceWidth: number,
  sourceHeight: number,
  detectionWidth: number,
  detectionHeight: number,
  maxErrorPx = 3,
): CheckerboardPoseResult | null {
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 3 || rows < 3 ||
      !Number.isFinite(squareMillimetres) || squareMillimetres <= 0 ||
      ![sourceWidth, sourceHeight, detectionWidth, detectionHeight].every(value => Number.isFinite(value) && value > 0) ||
      calibration.width !== sourceWidth || calibration.height !== sourceHeight || corners.length !== columns * rows) return null;

  const lookup = new Map(corners.map(corner => [`${corner.u}:${corner.v}`, corner]));
  const xIndices = [0, Math.round((columns - 1) / 2), columns - 1];
  const yIndices = [0, Math.round((rows - 1) / 2), rows - 1];
  const scaleX = sourceWidth / detectionWidth, scaleY = sourceHeight / detectionHeight;
  const points = [];
  for (const v of yIndices) for (const u of xIndices) {
    const corner = lookup.get(`${u}:${v}`);
    if (!corner || ![corner.x, corner.y].every(Number.isFinite)) return null;
    points.push({
      objectX: u * squareMillimetres / 1000,
      objectY: v * squareMillimetres / 1000,
      pixelX: corner.x * scaleX,
      pixelY: corner.y * scaleY,
    });
  }
  const pose = estimatePlanarPose(calibration, points, maxErrorPx);
  if (!pose) return null;
  const facing = Math.min(1, Math.max(-1, Math.abs(pose.rotationColumns[2][2])));
  return { pose, tiltDegrees: Math.acos(facing) * 180 / Math.PI };
}
