/** Workbench-only timing; video callback gaps are not camera sensor drop counts. */
export class WorkbenchTiming {
  private accumulatedMs=0;
  private activeSince:number | null=null;
  private lastPresented:number | undefined;
  displayCallbacks=0;
  observedVideoFrames=0;
  missedVideoCallbacks=0;

  start(now:number):void { if(this.activeSince===null)this.activeSince=now; this.lastPresented=undefined; }
  pause(now:number):void {
    if(this.activeSince!==null)this.accumulatedMs+=Math.max(0,now-this.activeSince);
    this.activeSince=null;this.lastPresented=undefined;
  }
  display():void { if(this.activeSince!==null)this.displayCallbacks++; }
  video(presentedFrames:number):void {
    if(this.activeSince===null || !Number.isInteger(presentedFrames) || presentedFrames<0)return;
    if(this.lastPresented!==undefined && presentedFrames>this.lastPresented)
      this.missedVideoCallbacks+=Math.max(0,presentedFrames-this.lastPresented-1);
    this.lastPresented=presentedFrames;this.observedVideoFrames++;
  }
  snapshot(now:number,processedFrames:number) {
    const elapsedSeconds=(this.accumulatedMs+(this.activeSince===null?0:Math.max(0,now-this.activeSince)))/1000;
    const rate=(count:number)=>elapsedSeconds>0?count/elapsedSeconds:0;
    return {activeSeconds:elapsedSeconds,processedFps:rate(processedFrames),workbenchDisplayFps:rate(this.displayCallbacks),
      observedVideoFps:rate(this.observedVideoFrames),observedVideoFrames:this.observedVideoFrames,missedVideoCallbacks:this.missedVideoCallbacks};
  }
}
