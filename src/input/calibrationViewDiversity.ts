import type { CheckerboardCorner } from './checkerboardPose.ts';

export interface CalibrationViewSignature {
  centerX: number;
  centerY: number;
  areaFraction: number;
  rotationRadians: number;
  perspectiveScaleChange: number;
}
export interface CalibrationViewDiversity {
  positionSpanX: number;
  positionSpanY: number;
  scaleRangeRatio: number;
  perspectiveRange: number;
  hasPositionSpread: boolean;
  hasDistanceSpread: boolean;
  hasTiltSpread: boolean;
  sufficient: boolean;
}

export function calibrationViewSignature(
  corners: readonly CheckerboardCorner[], columns: number, rows: number,
  width: number, height: number, perspectiveScaleChange: number,
): CalibrationViewSignature | null {
  if (corners.length !== columns * rows || columns < 3 || rows < 3 || width <= 0 || height <= 0) return null;
  const byGrid = new Map(corners.map(corner => [`${corner.u}:${corner.v}`, corner]));
  const get = (u: number, v: number) => byGrid.get(`${u}:${v}`);
  const polygon = [get(0, 0), get(columns - 1, 0), get(columns - 1, rows - 1), get(0, rows - 1)];
  if (polygon.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) return null;
  const points = polygon as CheckerboardCorner[];
  let twiceArea = 0, centerX = 0, centerY = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[i], b = points[(i + 1) % 4];
    twiceArea += a.x * b.y - b.x * a.y;
    centerX += a.x / 4; centerY += a.y / 4;
  }
  const areaFraction = Math.abs(twiceArea) * 0.5 / (width * height);
  if (!Number.isFinite(areaFraction) || areaFraction <= 0) return null;
  const rotationRadians = Math.atan2(points[1].y - points[0].y, points[1].x - points[0].x);
  return { centerX: centerX / width, centerY: centerY / height, areaFraction, rotationRadians, perspectiveScaleChange };
}

export function isDistinctCalibrationView(
  candidate: CalibrationViewSignature,
  previous: readonly CalibrationViewSignature[],
): boolean {
  return previous.length === 0 || previous.every(view => {
    const moved = Math.hypot(candidate.centerX - view.centerX, candidate.centerY - view.centerY) >= 0.075;
    const scaleRatio = Math.max(candidate.areaFraction, view.areaFraction) / Math.max(1e-6, Math.min(candidate.areaFraction, view.areaFraction));
    const changedScale = scaleRatio >= 1.15;
    let angleDelta = Math.abs(candidate.rotationRadians - view.rotationRadians) % (Math.PI * 2);
    if (angleDelta > Math.PI) angleDelta = Math.PI * 2 - angleDelta;
    const rotated = angleDelta >= Math.PI / 18;
    const changedPerspective = Math.abs(candidate.perspectiveScaleChange - view.perspectiveScaleChange) >= 7;
    return moved || changedScale || rotated || changedPerspective;
  });
}

export function assessCalibrationViewDiversity(views: readonly CalibrationViewSignature[]): CalibrationViewDiversity {
  const centersX = views.map(view => view.centerX), centersY = views.map(view => view.centerY);
  const areas = views.map(view => view.areaFraction), perspective = views.map(view => view.perspectiveScaleChange);
  const positionSpanX = centersX.length ? Math.max(...centersX) - Math.min(...centersX) : 0;
  const positionSpanY = centersY.length ? Math.max(...centersY) - Math.min(...centersY) : 0;
  const scaleRangeRatio = areas.length ? Math.max(...areas) / Math.max(1e-6, Math.min(...areas)) : 1;
  const perspectiveRange = perspective.length ? Math.max(...perspective) - Math.min(...perspective) : 0;
  const hasPositionSpread = Math.max(positionSpanX, positionSpanY) >= 0.12;
  const hasDistanceSpread = scaleRangeRatio >= 1.2;
  const hasTiltSpread = perspective.some(value => value >= 10) && perspectiveRange >= 7;
  return { positionSpanX, positionSpanY, scaleRangeRatio, perspectiveRange, hasPositionSpread,
    hasDistanceSpread, hasTiltSpread, sufficient: hasPositionSpread && hasDistanceSpread && hasTiltSpread };
}
