// Presentation direction only: never move a fighter or change match input.
export interface Footwork {
  /** +Z is forward; +X is the fighter's left. */
  forward: number;
  lateral: number;
  strength: number;
}
export const STATIONARY_FOOTWORK: Readonly<Footwork> = Object.freeze({forward:0,lateral:0,strength:0});

export function measureFootwork(
  dx:number,dz:number,yaw:number,dt:number,out:Footwork={...STATIONARY_FOOTWORK},
):Footwork {
  out.forward=out.lateral=out.strength=0;
  if(![dx,dz,yaw,dt].every(Number.isFinite)||dt<=0||dt>.25)return out;
  const distance=Math.hypot(dx,dz),speed=distance/dt;
  // Ignore jitter, arena/round resets, network teleports and large frame gaps.
  if(speed<.12||speed>8||distance>1.4)return out;
  const c=Math.cos(yaw),s=Math.sin(yaw);
  out.forward=(dx*s+dz*c)/distance;
  out.lateral=(dx*c-dz*s)/distance;
  out.strength=Math.min(1,speed/3);
  return out;
}

export class FootworkTracker {
  private x=0; private z=0; private initialized=false;
  private readonly result:Footwork={...STATIONARY_FOOTWORK};
  public observe(x:number,z:number,yaw:number,dt:number):Readonly<Footwork>{
    const dx=x-this.x,dz=z-this.z;
    const valid=this.initialized;
    this.x=x;this.z=z;this.initialized=Number.isFinite(x)&&Number.isFinite(z);
    if(!valid||!this.initialized)return measureFootwork(0,0,0,0,this.result);
    return measureFootwork(dx,dz,yaw,dt,this.result);
  }
  public reset():void{this.initialized=false;this.result.forward=this.result.lateral=this.result.strength=0;}
}
