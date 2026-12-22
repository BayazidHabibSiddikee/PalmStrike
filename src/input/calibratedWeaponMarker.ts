import type { CameraCalibration } from './cameraCalibration.ts';
import { estimatePlanarPose, type PlanarPose } from './planarPose.ts';
import { PoseFilter, type FilteredPose } from './poseFilter.ts';
import { SquareMarkerDetector, type SquareMarker } from './squareMarker.ts';
import { SquareMarkerTracker } from './squareMarkerTracking.ts';
import type { MarkerPoint } from './weaponMarker.ts';

const HALF_SIZE_METRES = 0.036;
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
  const corners=marker.corners.map((corner,index)=>({objectX:coordinates[index][0],objectY:coordinates[index][1],pixelX:corner.x,pixelY:corner.y}));
  return estimatePlanarPose(scaled,[...corners,...(marker.posePoints??[])],3);
}

function pointForMarker(marker: SquareMarker, trackId:number, identityChanged:boolean, pose?: FilteredPose): MarkerPoint {
  const centerX = marker.corners.reduce((sum,corner)=>sum+corner.x/4,0);
  const centerY = marker.corners.reduce((sum,corner)=>sum+corner.y/4,0);
  const side = marker.corners.reduce((sum,corner,index)=>sum+Math.hypot(corner.x-marker.corners[(index+1)%4].x,
    corner.y-marker.corners[(index+1)%4].y)/4,0);
  const rotation=Math.atan2(marker.corners[1].y-marker.corners[0].y,marker.corners[1].x-marker.corners[0].x);
  return {x:1-centerX/320,y:centerY/240,radius:side/640,radiusY:side/480,aspectRatio:1,rotation,
    confidence:Math.max(0.72,0.96-marker.errors*0.12),weaponId:marker.weaponId,trackId,identityChanged,pose};
}

/** Local square-fiducial path for calibrated Sword Duel; legacy ring detection remains the fallback. */
export class CalibratedWeaponMarkerTracker {
  private readonly detector = new SquareMarkerDetector(320,240);
  private readonly tracker=new SquareMarkerTracker(2,180,420);
  private readonly filters=new Map<number,PoseFilter>();
  private readonly previous=new Map<number,MarkerPoint>();
  private calibration?: CameraCalibration;
  public metrics = {durationMs:0,detections:0,posed:0,identityChanges:0,activeTracks:0};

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
    this.tracker.reset();this.filters.clear();this.previous.clear();
    this.metrics={durationMs:0,detections:0,posed:0,identityChanges:0,activeTracks:0};
  }

  detectAll(rgba:Uint8ClampedArray,sourceWidth:number,sourceHeight:number,now:number):MarkerPoint[] {
    const started=performance.now();
    const detected=this.detector.detectAll(rgba,2);
    const tracks=this.tracker.update(detected,now);
    const result:MarkerPoint[]=[];
    let identityChanges=0;
    const live=new Set<number>();
    for(const track of tracks){
      live.add(track.trackId);
      let filter=this.filters.get(track.trackId);
      if(!filter){filter=new PoseFilter(110,260);this.filters.set(track.trackId,filter);}
      if(track.identityChanged)identityChanges++;
      if(track.detected){
        const rawPose=this.calibration?poseForMarker(track.marker,this.calibration,sourceWidth,sourceHeight,320,240):null;
        const pose=filter.update(rawPose,track.marker.weaponId,now)??undefined;
        const point=pointForMarker(track.marker,track.trackId,track.identityChanged,pose);
        this.previous.set(track.trackId,point);result.push(point);
      }else{
        const held=filter.update(null,track.marker.weaponId,now),previous=this.previous.get(track.trackId);
        if(held?.held&&previous&&track.ageMs<=180){
          const point={...previous,confidence:(previous.confidence??0.72)*(1-track.ageMs/300),pose:held};
          this.previous.set(track.trackId,point);result.push(point);
        }else if(!held){this.previous.delete(track.trackId);}
      }
    }
    for(const id of this.filters.keys())if(!live.has(id)){this.filters.delete(id);this.previous.delete(id);}
    this.metrics={durationMs:performance.now()-started,detections:detected.length,posed:result.filter(marker=>!!marker.pose).length,
      identityChanges,activeTracks:this.filters.size};
    return result;
  }
}
