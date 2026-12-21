import type { CameraCalibration } from './cameraCalibration.ts';
import { estimatePlanarPose, type PlanarPose } from './planarPose.ts';
import { PoseFilter, type FilteredPose } from './poseFilter.ts';
import { SquareMarkerDetector, type SquareMarker } from './squareMarker.ts';
import type { MarkerPoint, MarkerWeaponId } from './weaponMarker.ts';

const HALF_SIZE_METRES = 0.036;
const MARKER_IDS: readonly MarkerWeaponId[] = ['chevalier_sword', 'soulsucker_sword'];

function poseForMarker(
  marker: SquareMarker,
  calibration: CameraCalibration,
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
): PlanarPose | null {
  if (calibration.width !== sourceWidth || calibration.height !== sourceHeight) return null;
  const scaleX = width / sourceWidth, scaleY = height / sourceHeight;
  const scaled = { ...calibration, width, height, fx: calibration.fx * scaleX, fy: calibration.fy * scaleY,
    cx: calibration.cx * scaleX, cy: calibration.cy * scaleY };
  const coordinates = [[-HALF_SIZE_METRES,-HALF_SIZE_METRES],[HALF_SIZE_METRES,-HALF_SIZE_METRES],
    [HALF_SIZE_METRES,HALF_SIZE_METRES],[-HALF_SIZE_METRES,HALF_SIZE_METRES]];
  return estimatePlanarPose(scaled, marker.corners.map((corner,index)=>({objectX:coordinates[index][0],objectY:coordinates[index][1],
    pixelX:corner.x,pixelY:corner.y})), 3);
}

function pointForMarker(marker: SquareMarker, pose?: FilteredPose): MarkerPoint {
  const centerX = marker.corners.reduce((sum,corner)=>sum+corner.x/4,0);
  const centerY = marker.corners.reduce((sum,corner)=>sum+corner.y/4,0);
  const side = marker.corners.reduce((sum,corner,index)=>sum+Math.hypot(corner.x-marker.corners[(index+1)%4].x,
    corner.y-marker.corners[(index+1)%4].y)/4,0);
  const rotation=Math.atan2(marker.corners[1].y-marker.corners[0].y,marker.corners[1].x-marker.corners[0].x);
  return {x:1-centerX/320,y:centerY/240,radius:side/640,radiusY:side/480,aspectRatio:1,rotation,
    confidence:Math.max(0.72,0.96-marker.errors*0.12),weaponId:marker.weaponId,pose};
}

/** Local square-fiducial path for calibrated Sword Duel; legacy ring detection remains the fallback. */
export class CalibratedWeaponMarkerTracker {
  private readonly detector = new SquareMarkerDetector(320,240);
  private readonly filters: Record<MarkerWeaponId,PoseFilter> = {
    chevalier_sword:new PoseFilter(110,260),soulsucker_sword:new PoseFilter(110,260),
  };
  private readonly previous: Partial<Record<MarkerWeaponId,MarkerPoint>> = {};
  private calibration?: CameraCalibration;
  public metrics = {durationMs:0,detections:0,posed:0};

  setCalibration(calibration?:CameraCalibration):void {
    if(this.calibration===calibration || (this.calibration && calibration &&
      this.calibration.width===calibration.width && this.calibration.height===calibration.height &&
      this.calibration.fx===calibration.fx && this.calibration.fy===calibration.fy && this.calibration.cx===calibration.cx &&
      this.calibration.cy===calibration.cy && this.calibration.k1===calibration.k1 && this.calibration.k2===calibration.k2 &&
      this.calibration.p1===calibration.p1 && this.calibration.p2===calibration.p2 && this.calibration.k3===calibration.k3))return;
    this.calibration=calibration;
    this.reset();
  }

  reset():void {
    for(const id of MARKER_IDS)this.filters[id].reset();
    delete this.previous.chevalier_sword;delete this.previous.soulsucker_sword;
    this.metrics={durationMs:0,detections:0,posed:0};
  }

  detectAll(rgba:Uint8ClampedArray,sourceWidth:number,sourceHeight:number,now:number):MarkerPoint[] {
    const started=performance.now();
    const detected=this.detector.detectAll(rgba,2);
    const counts:Record<MarkerWeaponId,number>={chevalier_sword:0,soulsucker_sword:0};
    for(const marker of detected)counts[marker.weaponId]++;
    const result:MarkerPoint[]=[];
    for(const id of MARKER_IDS){
      const matches=detected.filter(marker=>marker.weaponId===id);
      if(matches.length===1){
        const marker=matches[0];
        const rawPose=this.calibration?poseForMarker(marker,this.calibration,sourceWidth,sourceHeight,320,240):null;
        const pose=this.filters[id].update(rawPose,id,now)??undefined;
        const point=pointForMarker(marker,pose);
        this.previous[id]=point;
        result.push(point);
        continue;
      }
      if(counts[id]>1){this.filters[id].reset();delete this.previous[id];continue;}
      const held=this.filters[id].update(null,id,now);
      const previous=this.previous[id];
      if(held?.held && previous && held.ageMs<=180){
        const point={...previous,confidence:(previous.confidence??0.72)*(1-held.ageMs/300),pose:held};
        this.previous[id]=point;
        result.push(point);
      }else if(!held){delete this.previous[id];}
    }
    this.metrics={durationMs:performance.now()-started,detections:detected.length,posed:result.filter(marker=>!!marker.pose).length};
    return result;
  }
}
