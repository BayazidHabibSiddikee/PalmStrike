import type { FilteredPose } from './poseFilter.ts';

export interface PosePreviewPoint { x:number; y:number }
export interface PosePreviewGeometry {
  center:PosePreviewPoint;
  corners:[PosePreviewPoint,PosePreviewPoint,PosePreviewPoint,PosePreviewPoint];
  axes:{x:PosePreviewPoint;y:PosePreviewPoint;z:PosePreviewPoint};
}

function rotate(q:readonly number[],v:readonly number[]):[number,number,number]{
  const [x,y,z,w]=q,[vx,vy,vz]=v;
  const tx=2*(y*vz-z*vy),ty=2*(z*vx-x*vz),tz=2*(x*vy-y*vx);
  return [vx+w*tx+(y*tz-z*ty),vy+w*ty+(z*tx-x*tz),vz+w*tz+(x*ty-y*tx)];
}

/** Project a metric square-marker pose into an oblique camera-space diagnostic view. */
export function projectPosePreview(
  pose:Pick<FilteredPose,'cameraPosition'|'cameraQuaternion'>,
  width:number,height:number,markerWidthMetres=0.072,axisLengthMetres=0.12,
):PosePreviewGeometry|null{
  const [px,py,pz]=pose.cameraPosition,q=pose.cameraQuaternion;
  if(![width,height,markerWidthMetres,axisLengthMetres,px,py,pz,...q].every(Number.isFinite)||
    width<1||height<1||markerWidthMetres<=0||axisLengthMetres<=0||pz<=0||Math.abs(Math.hypot(...q)-1)>0.01)return null;
  const scale=Math.min(width/2.8,height/1.5),cameraX=width*0.78,cameraY=height*0.8;
  const project=(v:readonly number[]):PosePreviewPoint=>({x:cameraX+(v[0]-v[2]*0.35)*scale,y:cameraY+(v[1]-v[2]*0.3)*scale});
  const center=project([px,py,pz]),half=markerWidthMetres/2;
  const corners=[[-half,-half,0],[half,-half,0],[half,half,0],[-half,half,0]].map(local=>{
    const rotated=rotate(q,local);return project([px+rotated[0],py+rotated[1],pz+rotated[2]]);
  }) as PosePreviewGeometry['corners'];
  const endpoint=(axis:readonly number[])=>{const rotated=rotate(q,axis);return project([px+rotated[0]*axisLengthMetres,py+rotated[1]*axisLengthMetres,pz+rotated[2]*axisLengthMetres]);};
  return {center,corners,axes:{x:endpoint([1,0,0]),y:endpoint([0,1,0]),z:endpoint([0,0,1])}};
}
