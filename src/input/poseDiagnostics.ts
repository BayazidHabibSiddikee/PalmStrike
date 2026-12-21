import type { PlanarPose } from './planarPose.ts';
import type { MarkerWeaponId } from './weaponMarker.ts';
import type { FilteredPose } from './poseFilter.ts';

export interface PoseDiagnosticSample {
  timeMs:number;
  detected:boolean;
  confidence:number;
  reprojectionRmsPx:number|null;
  translationResidualM:number|null;
  rotationResidualDegrees:number|null;
  rawPosition:readonly [number,number,number]|null;
  filteredPosition:readonly [number,number,number]|null;
  rawOrientation:readonly [number,number,number,number]|null;
  filteredOrientation:readonly [number,number,number,number]|null;
  held:boolean;
  predictionMs:number;
}

function quaternionFromPose(pose:PlanarPose):[number,number,number,number]|null {
  const [a,b,c]=pose.rotationColumns;
  const m00=a[0],m01=b[0],m02=c[0],m10=a[1],m11=b[1],m12=c[1],m20=a[2],m21=b[2],m22=c[2];
  const trace=m00+m11+m22;
  let x:number,y:number,z:number,w:number,s:number;
  if(trace>0){s=Math.sqrt(trace+1)*2;w=s/4;x=(m21-m12)/s;y=(m02-m20)/s;z=(m10-m01)/s;}
  else if(m00>m11&&m00>m22){s=Math.sqrt(1+m00-m11-m22)*2;w=(m21-m12)/s;x=s/4;y=(m01+m10)/s;z=(m02+m20)/s;}
  else if(m11>m22){s=Math.sqrt(1+m11-m00-m22)*2;w=(m02-m20)/s;x=(m01+m10)/s;y=s/4;z=(m12+m21)/s;}
  else{s=Math.sqrt(1+m22-m00-m11)*2;w=(m10-m01)/s;x=(m02+m20)/s;y=(m12+m21)/s;z=s/4;}
  const norm=Math.hypot(x,y,z,w);
  return norm>1e-8&&Number.isFinite(norm)?[x/norm,y/norm,z/norm,w/norm]:null;
}

function quaternionDifferenceDegrees(a:readonly number[],b:readonly number[]):number {
  const dot=Math.abs(a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]);
  return 2*Math.acos(Math.max(-1,Math.min(1,dot)))*180/Math.PI;
}

export function poseDiagnosticSample(
  timeMs:number, detected:boolean, confidence:number, raw:PlanarPose|null, filtered:FilteredPose|null,
):PoseDiagnosticSample {
  const rawOrientation=raw?quaternionFromPose(raw):null;
  const filteredOrientation=filtered?.cameraQuaternion??null;
  const translationResidualM=raw&&filtered?Math.hypot(raw.translation[0]-filtered.cameraPosition[0],raw.translation[1]-filtered.cameraPosition[1],raw.translation[2]-filtered.cameraPosition[2]):null;
  const rotationResidualDegrees=rawOrientation&&filteredOrientation?quaternionDifferenceDegrees(rawOrientation,filteredOrientation):null;
  return {timeMs,detected,confidence:Math.max(0,Math.min(1,Number.isFinite(confidence)?confidence:0)),
    reprojectionRmsPx:raw?.reprojectionErrorPx??null,translationResidualM,rotationResidualDegrees,
    rawPosition:raw?.translation??null,filteredPosition:filtered?.cameraPosition??null,rawOrientation,filteredOrientation,
    held:filtered?.held??false,predictionMs:filtered?.predictionMs??0};
}

/** Bounded local-only diagnostic history, sampled on detector runs rather than display frames. */
export class PoseDiagnosticHistory {
  private readonly samples:Record<MarkerWeaponId,PoseDiagnosticSample[]>={chevalier_sword:[],soulsucker_sword:[]};
  constructor(private readonly limit=180){}
  clear():void {this.samples.chevalier_sword.length=0;this.samples.soulsucker_sword.length=0;}
  push(id:MarkerWeaponId,sample:PoseDiagnosticSample):void {
    const items=this.samples[id];items.push(sample);
    if(items.length>this.limit)items.splice(0,items.length-this.limit);
  }
  get(id:MarkerWeaponId):readonly PoseDiagnosticSample[]{return this.samples[id];}
  snapshot():Record<MarkerWeaponId,PoseDiagnosticSample[]> {
    return {chevalier_sword:this.samples.chevalier_sword.slice(),soulsucker_sword:this.samples.soulsucker_sword.slice()};
  }
}
