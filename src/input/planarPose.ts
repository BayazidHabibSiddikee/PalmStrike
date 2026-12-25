import { cameraRay, projectCameraPoint, type CameraCalibration } from './cameraCalibration.ts';

/** Object coordinates are metres on the marker plane; pixels use the unmirrored camera frame. */
export interface PlanarCorrespondence { objectX: number; objectY: number; pixelX: number; pixelY: number }
type Vec3 = [number, number, number];
export interface PlanarPose { translation: Vec3; rotationColumns: [Vec3, Vec3, Vec3]; reprojectionErrorPx: number; inlierCount: number; totalCount: number }

const dot = (a: Vec3, b: Vec3) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const norm = (a: Vec3) => Math.hypot(...a);
const scale = (a: Vec3, s: number): Vec3 => [a[0]*s,a[1]*s,a[2]*s];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];

/** Column-scaled, column-pivoted Householder QR for the overdetermined homography system. */
function solveLeastSquares(rows:number[][]):number[]|null {
  const count=8, matrix=rows.map(row=>row.slice()), scales=Array.from({length:count},(_,column)=>
    Math.hypot(...matrix.map(row=>row[column])));
  if(scales.some(value=>!Number.isFinite(value)||value<1e-15))return null;
  for(const row of matrix)for(let column=0;column<count;column++)row[column]/=scales[column];
  const permutation=Array.from({length:count},(_,index)=>index), diagonal:number[]=[];
  for(let k=0;k<count;k++){
    let pivot=k,pivotNorm=-1;
    for(let column=k;column<count;column++){
      let squared=0;for(let row=k;row<matrix.length;row++)squared+=matrix[row][column]**2;
      if(squared>pivotNorm){pivotNorm=squared;pivot=column;}
    }
    if(!Number.isFinite(pivotNorm)||pivotNorm<1e-24)return null;
    if(pivot!==k){for(const row of matrix)[row[k],row[pivot]]=[row[pivot],row[k]];[permutation[k],permutation[pivot]]=[permutation[pivot],permutation[k]];}
    const length=Math.sqrt(pivotNorm), first=matrix[k][k], alpha=-(first<0?-1:1)*length;
    const vector:number[]=[];for(let row=k;row<matrix.length;row++)vector.push(matrix[row][k]);
    vector[0]-=alpha;const squared=vector.reduce((sum,value)=>sum+value*value,0);
    if(!Number.isFinite(squared)||squared<1e-24)return null;
    const factor=2/squared;
    for(let column=k;column<=count;column++){
      let projection=0;for(let row=k;row<matrix.length;row++)projection+=vector[row-k]*matrix[row][column];
      projection*=factor;for(let row=k;row<matrix.length;row++)matrix[row][column]-=projection*vector[row-k];
    }
    matrix[k][k]=alpha;for(let row=k+1;row<matrix.length;row++)matrix[row][k]=0;diagonal.push(Math.abs(alpha));
  }
  const largest=Math.max(...diagonal);if(diagonal.some(value=>value<largest*1e-10))return null;
  const permuted=Array(count).fill(0) as number[];
  for(let row=count-1;row>=0;row--){let value=matrix[row][count];for(let column=row+1;column<count;column++)value-=matrix[row][column]*permuted[column];permuted[row]=value/matrix[row][row];}
  const solution=Array(count).fill(0) as number[];
  for(let column=0;column<count;column++)solution[permutation[column]]=permuted[column]/scales[permutation[column]];
  return solution.every(Number.isFinite)?solution:null;
}

/** Fit a calibrated homography to measured points and reject degenerate or poorly fitted poses. */
function fitPlanarPose(c: CameraCalibration, points: readonly PlanarCorrespondence[], maxErrorPx: number,
  rayCache?:ReadonlyMap<PlanarCorrespondence,{x:number;y:number;z:number}>): PlanarPose | null {
  if (points.length < 4 || !Number.isFinite(maxErrorPx) || maxErrorPx <= 0) return null;
  const rows: number[][] = [];
  for (const p of points) {
    if (![p.objectX,p.objectY,p.pixelX,p.pixelY].every(Number.isFinite)) return null;
    const ray = rayCache?.get(p)??cameraRay(c,p.pixelX,p.pixelY);
    if (!ray) return null;
    const {objectX:x, objectY:y} = p, u=ray.x, v=ray.y;
    rows.push([x,y,1,0,0,0,-u*x,-u*y,u], [0,0,0,x,y,1,-v*x,-v*y,v]);
  }
  const h=solveLeastSquares(rows);if(!h)return null;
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

/** Four-corner targets carry no redundant sample, so require a sound perimeter. */
function validOrderedQuad(points: readonly PlanarCorrespondence[], x: (p:PlanarCorrespondence)=>number, y: (p:PlanarCorrespondence)=>number): boolean {
  let winding=0;
  for(let index=0;index<4;index++){
    const a=points[index],b=points[(index+1)%4],d=points[(index+2)%4];
    const abx=x(b)-x(a),aby=y(b)-y(a),bcx=x(d)-x(b),bcy=y(d)-y(b);
    const cross=abx*bcy-aby*bcx,scale=Math.hypot(abx,aby)*Math.hypot(bcx,bcy);
    if(!Number.isFinite(cross)||!Number.isFinite(scale)||scale<1e-10||Math.abs(cross)<scale*1e-4)return false;
    const sign=Math.sign(cross);
    if(winding&&winding!==sign)return false;
    winding=sign;
  }
  return true;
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
  if(points.length===4 && (!validOrderedQuad(points,p=>p.objectX,p=>p.objectY) || !validOrderedQuad(points,p=>p.pixelX,p=>p.pixelY))) return null;
  if(points.length<6) return fitPlanarPose(c,points,maxErrorPx);
  const rayCache=new Map<PlanarCorrespondence,{x:number;y:number;z:number}>();
  for(const point of points){const ray=cameraRay(c,point.pixelX,point.pixelY);if(!ray)return null;rayCache.set(point,ray);}
  // The detector now supplies redundant inner-code landmarks. Most frames fit
  // every point directly; reserve the exhaustive bounded consensus path for
  // frames that actually contain an outlier.
  const allPointFit=fitPlanarPose(c,points,maxErrorPx,rayCache);
  if(allPointFit&&points.every(point=>pointError(c,allPointFit,point)<=maxErrorPx))return allPointFit;
  const required=Math.max(5,Math.ceil(points.length*0.8));
  let best: PlanarCorrespondence[]=[];
  let bestError=Infinity;
  const maxOmissions=points.length-required;
  const evaluateOmissions=(omissionCount:number,omitted:number[],start:number):void=>{
    if(omitted.length===omissionCount){
      const omittedSet=new Set(omitted),subset=points.filter((_,index)=>!omittedSet.has(index));
      const candidate=fitPlanarPose(c,subset,maxErrorPx,rayCache);if(!candidate)return;
      const inliers=points.filter(point=>pointError(c,candidate,point)<=maxErrorPx);
      if(inliers.length<required)return;
      const error=inliers.reduce((sum,point)=>sum+pointError(c,candidate,point)**2,0);
      if(inliers.length>best.length||(inliers.length===best.length&&error<bestError)){best=inliers;bestError=error;}
      return;
    }
    for(let index=start;index<=points.length-(omissionCount-omitted.length);index++){
      omitted.push(index);evaluateOmissions(omissionCount,omitted,index+1);omitted.pop();
    }
  };
  for(let omissionCount=1;omissionCount<=maxOmissions;omissionCount++){
    evaluateOmissions(omissionCount,[],0);
    if(best.length>=points.length-omissionCount)break;
  }
  if(best.length<required)return null;
  const refined=fitPlanarPose(c,best,maxErrorPx,rayCache);
  if(!refined || best.some(p=>pointError(c,refined,p)>maxErrorPx))return null;
  return {...refined,inlierCount:best.length,totalCount:points.length};
}
