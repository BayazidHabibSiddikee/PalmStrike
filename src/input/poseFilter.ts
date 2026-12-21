import type { PlanarPose } from './planarPose.ts';
import type { MarkerWeaponId } from './weaponMarker.ts';

type Quaternion = [number,number,number,number]; // x,y,z,w
type Vector = [number,number,number];
export interface FilteredPose {
  weaponId:MarkerWeaponId; cameraPosition:Vector; cameraQuaternion:Quaternion;
  threePosition:Vector; threeQuaternion:Quaternion; held:boolean; ageMs:number; reprojectionErrorPx:number;
  /** Filled by FighterRig from webcam-camera coordinates; local rendering only. */
  rigPosition?:Vector; worldQuaternion?:Quaternion;
}
const dot=(a:readonly number[],b:readonly number[])=>a.reduce((sum,v,i)=>sum+v*b[i],0);

/** Convert a proper orthonormal matrix (columns) to a unit quaternion. */
function quaternion(pose:PlanarPose):Quaternion | null {
  const [a,b,c]=pose.rotationColumns;
  if(![...a,...b,...c,...pose.translation,pose.reprojectionErrorPx].every(Number.isFinite) || pose.translation[2]<=0 || pose.reprojectionErrorPx<0 ||
    [a,b,c].some(v=>Math.abs(dot(v,v)-1)>0.02) || Math.abs(dot(a,b))>0.02 || Math.abs(dot(a,c))>0.02 || Math.abs(dot(b,c))>0.02 ||
    (a[1]*b[2]-a[2]*b[1])*c[0]+(a[2]*b[0]-a[0]*b[2])*c[1]+(a[0]*b[1]-a[1]*b[0])*c[2]<0.98)return null;
  const m00=a[0],m01=b[0],m02=c[0],m10=a[1],m11=b[1],m12=c[1],m20=a[2],m21=b[2],m22=c[2];
  let x:number,y:number,z:number,w:number,s:number;
  const trace=m00+m11+m22;
  if(trace>0){s=Math.sqrt(trace+1)*2;w=s/4;x=(m21-m12)/s;y=(m02-m20)/s;z=(m10-m01)/s;}
  else if(m00>m11 && m00>m22){s=Math.sqrt(1+m00-m11-m22)*2;w=(m21-m12)/s;x=s/4;y=(m01+m10)/s;z=(m02+m20)/s;}
  else if(m11>m22){s=Math.sqrt(1+m11-m00-m22)*2;w=(m02-m20)/s;x=(m01+m10)/s;y=s/4;z=(m12+m21)/s;}
  else{s=Math.sqrt(1+m22-m00-m11)*2;w=(m10-m01)/s;x=(m02+m20)/s;y=(m12+m21)/s;z=s/4;}
  const n=Math.hypot(x,y,z,w);return n>0 && Number.isFinite(n)?[x/n,y/n,z/n,w/n]:null;
}

function slerp(a:Quaternion,b:Quaternion,alpha:number):Quaternion {
  let d=dot(a,b), target=b;
  if(d<0){target=[-b[0],-b[1],-b[2],-b[3]];d=-d;}
  d=Math.max(-1,Math.min(1,d));
  const theta=Math.acos(d), sin=Math.sin(theta);
  const wa=sin<1e-6?1-alpha:Math.sin((1-alpha)*theta)/sin;
  const wb=sin<1e-6?alpha:Math.sin(alpha*theta)/sin;
  const q:Quaternion=[a[0]*wa+target[0]*wb,a[1]*wa+target[1]*wb,a[2]*wa+target[2]*wb,a[3]*wa+target[3]*wb];
  const n=Math.hypot(...q);return [q[0]/n,q[1]/n,q[2]/n,q[3]/n];
}

/** Smooth only accepted measurements; held samples are explicitly marked and expire. */
export class PoseFilter {
  private state:{id:MarkerWeaponId; position:Vector; orientation:Quaternion; error:number; seen:number}|null=null;
  private lastTime=-Infinity;
  constructor(private readonly tauMs=180,private readonly holdMs=300){}
  reset():void {this.state=null;this.lastTime=-Infinity;}
  update(pose:PlanarPose | null,id:MarkerWeaponId | null,now:number):FilteredPose | null {
    if(!Number.isFinite(now) || now<this.lastTime)return null;
    const dt=now-this.lastTime;this.lastTime=now;
    if(id && this.state && this.state.id!==id)this.state=null;
    const q=pose && id ? quaternion(pose):null;
    if(q && pose && id){
      if(!this.state || this.state.id!==id || now-this.state.seen>this.holdMs){
        this.state={id,position:[...pose.translation],orientation:q,error:pose.reprojectionErrorPx,seen:now};
      }else{
        const alpha=1-Math.exp(-Math.max(0,dt)/Math.max(1,this.tauMs));
        this.state.position=this.state.position.map((v,i)=>v+(pose.translation[i]-v)*alpha) as Vector;
        this.state.orientation=slerp(this.state.orientation,q,alpha);this.state.error+= (pose.reprojectionErrorPx-this.state.error)*alpha;this.state.seen=now;
      }
    }
    const state=this.state;if(!state)return null;
    const age=now-state.seen;if(age>this.holdMs){this.state=null;return null;}
    const [x,y,z,w]=state.orientation, [px,py,pz]=state.position;
    // Camera coordinates use +Y down and +Z forward. Rotate by pi about X
    // to obtain Three.js camera coordinates (+Y up, -Z forward).
    return {weaponId:state.id,cameraPosition:[px,py,pz],cameraQuaternion:[x,y,z,w],
      threePosition:[px,-py,-pz],threeQuaternion:[w,-z,y,-x],held:!q,ageMs:age,reprojectionErrorPx:state.error};
  }
}
