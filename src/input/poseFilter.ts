import type { PlanarPose } from './planarPose.ts';
import type { MarkerWeaponId } from './weaponMarker.ts';

type Quaternion = [number,number,number,number]; // x,y,z,w
type Vector = [number,number,number];
export interface FilteredPose {
  weaponId:MarkerWeaponId; cameraPosition:Vector; cameraQuaternion:Quaternion;
  threePosition:Vector; threeQuaternion:Quaternion; held:boolean; ageMs:number; reprojectionErrorPx:number;
  predictionMs?:number; smoothingTauMs?:number;
  measurementRejected?:'translation'|'rotation';
  /** Filled by FighterRig from webcam-camera coordinates; local rendering only. */
  rigPosition?:Vector; worldQuaternion?:Quaternion;
}
const dot=(a:readonly number[],b:readonly number[])=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
const multiply=(a:Quaternion,b:Quaternion):Quaternion=>[
  a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
  a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2],
];
const normalized=(q:Quaternion):Quaternion=>{const n=Math.hypot(...q);return n>1e-9&&Number.isFinite(n)?[q[0]/n,q[1]/n,q[2]/n,q[3]/n]:[0,0,0,1];};
function angularVelocity(from:Quaternion,to:Quaternion,dtSeconds:number):Vector {
  let target=to;if(dot(from,target)<0)target=[-to[0],-to[1],-to[2],-to[3]];
  const delta=normalized(multiply(target,[-from[0],-from[1],-from[2],from[3]]));
  const vectorLength=Math.hypot(delta[0],delta[1],delta[2]);
  if(vectorLength<1e-7||dtSeconds<=0)return [0,0,0];
  const angle=2*Math.atan2(vectorLength,Math.max(0,delta[3])),speed=Math.min(12,angle/dtSeconds);
  return [delta[0]/vectorLength*speed,delta[1]/vectorLength*speed,delta[2]/vectorLength*speed];
}
function predictQuaternion(orientation:Quaternion,velocity:Vector,seconds:number):Quaternion {
  const speed=Math.hypot(...velocity);if(speed<1e-6||seconds<=0)return orientation;
  const half=speed*seconds*0.5,s=Math.sin(half)/speed;
  return normalized(multiply([velocity[0]*s,velocity[1]*s,velocity[2]*s,Math.cos(half)],orientation));
}

/** Convert a proper orthonormal matrix (columns) to a unit quaternion. */
function quaternion(pose:PlanarPose):Quaternion | null {
  const [a,b,c]=pose.rotationColumns;
  const correspondenceCountsValid=Number.isInteger(pose.inlierCount)&&Number.isInteger(pose.totalCount)&&
    pose.totalCount>=4&&pose.totalCount<=12&&pose.inlierCount>=4&&pose.inlierCount<=pose.totalCount&&
    pose.inlierCount>=(pose.totalCount<6?pose.totalCount:Math.max(5,Math.ceil(pose.totalCount*0.8)));
  if(![...a,...b,...c,...pose.translation,pose.reprojectionErrorPx].every(Number.isFinite) || pose.translation[2]<=0 || pose.reprojectionErrorPx<0 ||
    !correspondenceCountsValid ||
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
  private state:{id:MarkerWeaponId; position:Vector; orientation:Quaternion; measuredPosition:Vector; velocity:Vector; angularVelocity:Vector; error:number; seen:number; smoothingTauMs:number}|null=null;
  private lastTime=-Infinity;
  constructor(private readonly tauMs=180,private readonly holdMs=300,private readonly predictionMs=80){}
  reset():void {this.state=null;this.lastTime=-Infinity;}
  update(pose:PlanarPose | null,id:MarkerWeaponId | null,now:number):FilteredPose | null {
    if(!Number.isFinite(now) || now<this.lastTime)return null;
    const dt=now-this.lastTime;this.lastTime=now;
    if(id && this.state && this.state.id!==id)this.state=null;
    const q=pose && id ? quaternion(pose):null;
    let measurementRejected:FilteredPose['measurementRejected'];
    if(q&&pose&&id&&this.state&&this.state.id===id){
      const elapsed=Math.max(0,now-this.state.seen)/1000;
      const displacement=Math.hypot(pose.translation[0]-this.state.measuredPosition[0],pose.translation[1]-this.state.measuredPosition[1],pose.translation[2]-this.state.measuredPosition[2]);
      const orientationDot=Math.min(1,Math.abs(dot(q,this.state.orientation)));
      const angularDisplacement=2*Math.acos(orientationDot);
      if(displacement>0.08+elapsed*10)measurementRejected='translation';
      else if(angularDisplacement>0.5+elapsed*24)measurementRejected='rotation';
    }
    const acceptedMeasurement=!!q&&!!pose&&!!id&&!measurementRejected;
    if(acceptedMeasurement&&q&&pose&&id){
      if(!this.state || this.state.id!==id || now-this.state.seen>this.holdMs){
        this.state={id,position:[...pose.translation],orientation:q,measuredPosition:[...pose.translation],velocity:[0,0,0],angularVelocity:[0,0,0],error:pose.reprojectionErrorPx,seen:now,smoothingTauMs:this.tauMs};
      }else{
        const measurementDt=Math.max(1,now-this.state.seen);
        const measuredSpeed=Math.hypot(pose.translation[0]-this.state.measuredPosition[0],pose.translation[1]-this.state.measuredPosition[1],pose.translation[2]-this.state.measuredPosition[2])/measurementDt*1000;
        const smoothingTauMs=clamp(this.tauMs/(1+measuredSpeed*1.8),Math.max(8,this.tauMs*0.25),this.tauMs);
        const alpha=1-Math.exp(-Math.max(0,dt)/Math.max(1,smoothingTauMs));
        const previousPosition=this.state.position,previousOrientation=this.state.orientation;
        this.state.position=this.state.position.map((v,i)=>v+(pose.translation[i]-v)*alpha) as Vector;
        this.state.orientation=slerp(this.state.orientation,q,alpha);this.state.error+= (pose.reprojectionErrorPx-this.state.error)*alpha;this.state.seen=now;
        if(dt>0){
          const velocityDt=Math.max(dt,measurementDt);
          const instantaneous=this.state.position.map((value,i)=>clamp((value-previousPosition[i])/(velocityDt/1000),-4,4));
          this.state.velocity=this.state.velocity.map((value,i)=>value*0.65+instantaneous[i]*0.35) as Vector;
          const angular=angularVelocity(previousOrientation,this.state.orientation,dt/1000);
          this.state.angularVelocity=this.state.angularVelocity.map((value,i)=>value*0.65+angular[i]*0.35) as Vector;
        }
        this.state.measuredPosition=[...pose.translation];this.state.smoothingTauMs=smoothingTauMs;
      }
    }
    const state=this.state;if(!state)return null;
    const age=now-state.seen;if(age>this.holdMs){this.state=null;return null;}
    const predictionMs=!acceptedMeasurement?Math.min(age,Math.max(0,this.predictionMs)):0;
    const posePosition:Vector=[state.position[0]+state.velocity[0]*predictionMs/1000,state.position[1]+state.velocity[1]*predictionMs/1000,state.position[2]+state.velocity[2]*predictionMs/1000];
    const poseOrientation=!q?predictQuaternion(state.orientation,state.angularVelocity,predictionMs/1000):state.orientation;
    const [x,y,z,w]=poseOrientation, [px,py,pz]=posePosition;
    // Camera coordinates use +Y down and +Z forward. Rotate by pi about X
    // to obtain Three.js camera coordinates (+Y up, -Z forward).
    return {weaponId:state.id,cameraPosition:[px,py,pz],cameraQuaternion:[x,y,z,w],
      threePosition:[px,-py,-pz],threeQuaternion:[w,-z,y,-x],held:!acceptedMeasurement,ageMs:age,reprojectionErrorPx:state.error,predictionMs,smoothingTauMs:state.smoothingTauMs,measurementRejected};
  }
}
