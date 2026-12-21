import { cameraRay, projectCameraPoint, type CameraCalibration } from './cameraCalibration.ts';

/** Object coordinates are metres on the marker plane; pixels use the unmirrored camera frame. */
export interface PlanarCorrespondence { objectX: number; objectY: number; pixelX: number; pixelY: number }
type Vec3 = [number, number, number];
export interface PlanarPose { translation: Vec3; rotationColumns: [Vec3, Vec3, Vec3]; reprojectionErrorPx: number; inlierCount: number; totalCount: number }

const dot = (a: Vec3, b: Vec3) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm = (a: Vec3) => Math.hypot(...a);
const scale = (a: Vec3, s: number): Vec3 => [a[0]*s,a[1]*s,a[2]*s];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

/** Fit a calibrated homography to measured points and reject degenerate or poorly fitted poses. */
function fitPlanarPose(c: CameraCalibration, points: readonly PlanarCorrespondence[], maxErrorPx: number): PlanarPose | null {
  if (points.length < 4 || !Number.isFinite(maxErrorPx) || maxErrorPx <= 0) return null;
  const rows: number[][] = [];
  for (const p of points) {
    if (![p.objectX,p.objectY,p.pixelX,p.pixelY].every(Number.isFinite)) return null;
    const ray = cameraRay(c,p.pixelX,p.pixelY);
    if (!ray) return null;
    const {objectX:x, objectY:y} = p, u=ray.x, v=ray.y;
    rows.push([x,y,1,0,0,0,-u*x,-u*y,u], [0,0,0,x,y,1,-v*x,-v*y,v]);
  }
  // Solve least squares via normal equations with pivoting. Degenerate configurations are rejected.
  const a = Array.from({length:8},(_,i) => Array.from({length:9},(_,j) =>
    rows.reduce((sum,row) => sum + row[i]*row[j],0)));
  for (let i=0;i<8;i++) {
    let pivot=i;
    for (let j=i+1;j<8;j++) if (Math.abs(a[j][i])>Math.abs(a[pivot][i])) pivot=j;
    if (Math.abs(a[pivot][i])<1e-12) return null;
    [a[i],a[pivot]]=[a[pivot],a[i]];
    const d=a[i][i]; for(let j=i;j<9;j++) a[i][j]/=d;
    for(let k=0;k<8;k++) if(k!==i) { const f=a[k][i]; for(let j=i;j<9;j++) a[k][j]-=f*a[i][j]; }
  }
  const h=a.map(row=>row[8]);
  const h1:Vec3=[h[0],h[3],h[6]], h2:Vec3=[h[1],h[4],h[7]], h3:Vec3=[h[2],h[5],1];
  const s=2/(norm(h1)+norm(h2));
  if (!Number.isFinite(s) || s<=0) return null;
  const r1=scale(h1,1/norm(h1));
  const orth:Vec3=[h2[0]-dot(h2,r1)*r1[0],h2[1]-dot(h2,r1)*r1[1],h2[2]-dot(h2,r1)*r1[2]];
  if (norm(orth)<1e-9) return null;
  const r2=scale(orth,1/norm(orth)), r3=cross(r1,r2), t=scale(h3,s);
  let squared=0;
  for (const p of points) {
    const q=projectCameraPoint(c,t[0]+r1[0]*p.objectX+r2[0]*p.objectY,t[1]+r1[1]*p.objectX+r2[1]*p.objectY,t[2]+r1[2]*p.objectX+r2[2]*p.objectY);
    if(!q) return null;
    squared+=(q.x-p.pixelX)**2+(q.y-p.pixelY)**2;
  }
  const error=Math.sqrt(squared/points.length);
  return Number.isFinite(error) && error<=maxErrorPx ? {translation:t,rotationColumns:[r1,r2,r3],reprojectionErrorPx:error,inlierCount:points.length,totalCount:points.length} : null;
}

function pointError(c: CameraCalibration, pose: PlanarPose, p: PlanarCorrespondence): number {
  const [r1,r2]=pose.rotationColumns, t=pose.translation;
  const q=projectCameraPoint(c,t[0]+r1[0]*p.objectX+r2[0]*p.objectY,t[1]+r1[1]*p.objectX+r2[1]*p.objectY,t[2]+r1[2]*p.objectX+r2[2]*p.objectY);
  return q ? Math.hypot(q.x-p.pixelX,q.y-p.pixelY) : Infinity;
}

/** Deterministic bounded consensus for six to twelve correspondences. Four or five points
 * retain strict all-point fitting. Planar pose ambiguity remains unresolved. */
export function estimatePlanarPose(c: CameraCalibration, points: readonly PlanarCorrespondence[], maxErrorPx = 3): PlanarPose | null {
  if(points.length<4 || points.length>12 || !Number.isFinite(maxErrorPx) || maxErrorPx<=0 ||
    points.some(p=>![p.objectX,p.objectY,p.pixelX,p.pixelY].every(Number.isFinite))) return null;
  for(let i=0;i<points.length;i++) for(let j=0;j<i;j++) {
    if ((points[i].objectX===points[j].objectX && points[i].objectY===points[j].objectY) ||
        (points[i].pixelX===points[j].pixelX && points[i].pixelY===points[j].pixelY)) return null;
  }
  if(points.length<6) return fitPlanarPose(c,points,maxErrorPx);
  const required=Math.max(5,Math.ceil(points.length*0.8));
  let best: PlanarCorrespondence[]=[];
  let bestError=Infinity;
  for(let a=0;a<points.length-3;a++) for(let b=a+1;b<points.length-2;b++)
    for(let d=b+1;d<points.length-1;d++) for(let e=d+1;e<points.length;e++) {
      const candidate=fitPlanarPose(c,[points[a],points[b],points[d],points[e]],maxErrorPx);
      if(!candidate)continue;
      const inliers=points.filter(p=>pointError(c,candidate,p)<=maxErrorPx);
      if(inliers.length<required)continue;
      const error=inliers.reduce((sum,p)=>sum+pointError(c,candidate,p)**2,0);
      if(inliers.length>best.length || (inliers.length===best.length && error<bestError)){best=inliers;bestError=error;}
    }
  if(best.length<required)return null;
  const refined=fitPlanarPose(c,best,maxErrorPx);
  if(!refined || best.some(p=>pointError(c,refined,p)>maxErrorPx))return null;
  return {...refined,inlierCount:best.length,totalCount:points.length};
}
