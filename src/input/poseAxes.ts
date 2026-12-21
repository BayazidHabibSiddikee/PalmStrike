import { projectCameraPoint, type CameraCalibration } from './cameraCalibration.ts';
import type { FilteredPose } from './poseFilter.ts';

type Point = {x:number;y:number};
export interface ProjectedPoseAxes { origin:Point; x:Point; y:Point; z:Point }

/** Project marker-local axes onto the raw, unmirrored camera image. */
export function projectPoseAxes(calibration:CameraCalibration, pose:FilteredPose, lengthMetres=0.036):ProjectedPoseAxes | null {
  const [x,y,z,w]=pose.cameraQuaternion, [px,py,pz]=pose.cameraPosition;
  if(![x,y,z,w,px,py,pz,lengthMetres].every(Number.isFinite) || lengthMetres<=0 || Math.abs(Math.hypot(x,y,z,w)-1)>0.01)return null;
  const origin=projectCameraPoint(calibration,px,py,pz);
  // Rotation matrix columns for an x,y,z,w quaternion.
  const columns=[[1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w)],
    [2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w)],
    [2*(x*z+y*w),2*(y*z-x*w),1-2*(x*x+y*y)]];
  const ends=columns.map(c=>projectCameraPoint(calibration,px+lengthMetres*c[0],py+lengthMetres*c[1],pz+lengthMetres*c[2]));
  if(!origin || !ends[0] || !ends[1] || !ends[2])return null;
  return {origin,x:ends[0],y:ends[1],z:ends[2]};
}
