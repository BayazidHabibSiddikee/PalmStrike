import type { CheckerboardCorner } from './checkerboardPose.ts';

export interface CalibrationViewSignature {
  centerX: number;
  centerY: number;
  areaFraction: number;
  rotationRadians: number;
  perspectiveScaleChange: number;
  /** Metric pose is populated only when intrinsics match the source camera and resolution. */
  pose?: { translation: [number,number,number]; rotationColumns: [[number,number,number],[number,number,number],[number,number,number]] };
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
  pose?: CalibrationViewSignature['pose'],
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
  return { centerX: centerX / width, centerY: centerY / height, areaFraction, rotationRadians, perspectiveScaleChange,
    ...(pose && [...pose.translation,...pose.rotationColumns.flat()].every(Number.isFinite)?{pose}: {}) };
}

function poseDifference(a:NonNullable<CalibrationViewSignature['pose']>,b:NonNullable<CalibrationViewSignature['pose']>):{position:number;distanceRatio:number;rotationDegrees:number}{
  const position=Math.hypot(a.translation[0]-b.translation[0],a.translation[1]-b.translation[1],a.translation[2]-b.translation[2]);
  const distanceRatio=Math.max(a.translation[2],b.translation[2])/Math.max(1e-6,Math.min(a.translation[2],b.translation[2]));
  let trace=0;
  for(let column=0;column<3;column++)for(let row=0;row<3;row++)trace+=a.rotationColumns[column][row]*b.rotationColumns[column][row];
  return {position,distanceRatio,rotationDegrees:Math.acos(Math.max(-1,Math.min(1,(trace-1)/2)))*180/Math.PI};
}

export function isDistinctCalibrationView(
  candidate: CalibrationViewSignature,
  previous: readonly CalibrationViewSignature[],
): boolean {
  return previous.length === 0 || previous.every(view => {
    if(candidate.pose && view.pose){
      const pose=poseDifference(candidate.pose,view.pose);
      return pose.position>=0.025 || pose.distanceRatio>=1.15 || pose.rotationDegrees>=7;
    }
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
  if(views.length && views.every(view=>!!view.pose)){
    const poses=views.map(view=>view.pose!);
    const xs=poses.map(pose=>pose.translation[0]/Math.max(0.05,pose.translation[2]));
    const ys=poses.map(pose=>pose.translation[1]/Math.max(0.05,pose.translation[2]));
    const depths=poses.map(pose=>pose.translation[2]);
    const tilts=poses.map(pose=>Math.acos(Math.max(-1,Math.min(1,Math.abs(pose.rotationColumns[2][2]))))*180/Math.PI);
    const positionSpanX=Math.max(...xs)-Math.min(...xs),positionSpanY=Math.max(...ys)-Math.min(...ys);
    const scaleRangeRatio=Math.max(...depths)/Math.max(1e-6,Math.min(...depths));
    let perspectiveRange=0;
    for(let i=0;i<poses.length;i++)for(let j=0;j<i;j++){
      const a=poses[i].rotationColumns[2],b=poses[j].rotationColumns[2];
      perspectiveRange=Math.max(perspectiveRange,Math.acos(Math.max(-1,Math.min(1,Math.abs(a[0]*b[0]+a[1]*b[1]+a[2]*b[2]))))*180/Math.PI);
    }
    // Intrinsics fitting needs board translations along both image axes. A large
    // horizontal sweep alone can look diverse while leaving vertical distortion
    // and principal-point estimates poorly constrained.
    const hasPositionSpread=positionSpanX>=0.12&&positionSpanY>=0.12;
    const hasDistanceSpread=scaleRangeRatio>=1.2;
    const hasTiltSpread=Math.max(...tilts)>=10 && perspectiveRange>=7;
    return {positionSpanX,positionSpanY,scaleRangeRatio,perspectiveRange,hasPositionSpread,hasDistanceSpread,hasTiltSpread,
      sufficient:hasPositionSpread&&hasDistanceSpread&&hasTiltSpread};
  }
  const centersX = views.map(view => view.centerX), centersY = views.map(view => view.centerY);
  const areas = views.map(view => view.areaFraction), perspective = views.map(view => view.perspectiveScaleChange);
  const positionSpanX = centersX.length ? Math.max(...centersX) - Math.min(...centersX) : 0;
  const positionSpanY = centersY.length ? Math.max(...centersY) - Math.min(...centersY) : 0;
  const scaleRangeRatio = areas.length ? Math.max(...areas) / Math.max(1e-6, Math.min(...areas)) : 1;
  const perspectiveRange = perspective.length ? Math.max(...perspective) - Math.min(...perspective) : 0;
  // Require coverage in both image axes; a one-dimensional sweep is not a
  // sufficiently constrained set for camera intrinsics.
  const hasPositionSpread = positionSpanX >= 0.12 && positionSpanY >= 0.12;
  const hasDistanceSpread = scaleRangeRatio >= 1.2;
  const hasTiltSpread = perspective.some(value => value >= 10) && perspectiveRange >= 7;
  return { positionSpanX, positionSpanY, scaleRangeRatio, perspectiveRange, hasPositionSpread,
    hasDistanceSpread, hasTiltSpread, sufficient: hasPositionSpread && hasDistanceSpread && hasTiltSpread };
}
