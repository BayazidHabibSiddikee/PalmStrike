export type MarkerHandVector=[number,number,number];

/** Maps metric marker motion relative to a settled guard pose into bounded fighter-local hand motion. */
export class MarkerHandControl {
  private origin:MarkerHandVector|null=null;
  private originTarget:MarkerHandVector|null=null;
  private lastPosition:MarkerHandVector|null=null;
  private stableSince=-Infinity;
  private lastSeen=-Infinity;
  private ready=false;
  private readonly mapped:MarkerHandVector=[0,0,0];
  constructor(private readonly stabilityMs=280,private readonly translationGain=0.9,private readonly lossResetMs=280){}

  reset():void {this.origin=null;this.originTarget=null;this.lastPosition=null;this.stableSince=-Infinity;this.lastSeen=-Infinity;this.ready=false;}

  update(position:readonly number[]|null,trackedTarget:readonly number[],now:number):{target:MarkerHandVector|null;ready:boolean}{
    if(!Number.isFinite(now)||trackedTarget.length!==3||!trackedTarget.every(Number.isFinite)||
      (position!==null&&(position.length!==3||!position.every(Number.isFinite))))return {target:null,ready:this.ready};
    if(!position){if(now-this.lastSeen>this.lossResetMs)this.reset();return {target:this.ready&&now-this.lastSeen<=this.lossResetMs?this.mapped:null,ready:this.ready};}
    if(this.lastSeen>0&&now-this.lastSeen>this.lossResetMs)this.reset();
    this.lastSeen=now;
    const current=position as MarkerHandVector;
    if(!this.origin){this.origin=[...current];this.originTarget=[...trackedTarget] as MarkerHandVector;this.lastPosition=[...current];this.stableSince=now;return {target:null,ready:false};}
    if(!this.ready){
      if(Math.hypot(current[0]-this.lastPosition![0],current[1]-this.lastPosition![1],current[2]-this.lastPosition![2])>0.035){
        this.origin=[...current];this.originTarget=[...trackedTarget] as MarkerHandVector;this.stableSince=now;
      }else if(now-this.stableSince>=this.stabilityMs){
        this.origin=[...current];this.originTarget=[...trackedTarget] as MarkerHandVector;this.ready=true;
        this.mapped[0]=this.originTarget[0];this.mapped[1]=this.originTarget[1];this.mapped[2]=this.originTarget[2];
      }
      this.lastPosition=[...current];
      return {target:null,ready:this.ready};
    }
    this.mapped[0]=this.originTarget![0]+(current[0]-this.origin![0])*this.translationGain;
    this.mapped[1]=this.originTarget![1]+(current[1]-this.origin![1])*this.translationGain;
    this.mapped[2]=this.originTarget![2]+(current[2]-this.origin![2])*this.translationGain;
    return {target:this.mapped,ready:true};
  }
}
