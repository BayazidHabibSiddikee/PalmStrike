export interface RenderCallRateSnapshot {
  backend:'webgl'|'unavailable';
  sampleCount:number;
  medianCallsPerSecond:number|null;
  p95CallsPerSecond:number|null;
}

/** Counts actual renderer.info frame increments in one-second windows, independent of game dt. */
export class RenderCallRateMonitor {
  private readonly samples=new Float32Array(30);
  private sampleCount=0;
  private sampleCursor=0;
  private windowStartedAt=NaN;
  private windowStartFrame=0;
  private lastTimestamp=NaN;
  private lastFrame=NaN;
  private backend:RenderCallRateSnapshot['backend']='unavailable';

  private clearSamples():void {this.samples.fill(0);this.sampleCount=0;this.sampleCursor=0;}
  reset():void {
    this.clearSamples();
    this.windowStartedAt=NaN;this.windowStartFrame=0;this.lastTimestamp=NaN;this.lastFrame=NaN;
  }

  /** Returns true once a new approximately one-second renderer-call sample is available. */
  record(timestampMs:number,rendererFrame:number|null):boolean {
    if(!Number.isFinite(timestampMs)||timestampMs<0)throw new Error('Invalid renderer measurement timestamp.');
    const nextBackend=rendererFrame!==null&&Number.isSafeInteger(rendererFrame)&&rendererFrame>=0?'webgl':'unavailable';
    if(nextBackend!==this.backend){this.reset();this.backend=nextBackend;}
    if(nextBackend==='unavailable'){this.lastTimestamp=timestampMs;return false;}
    if(Number.isFinite(this.lastFrame)&&rendererFrame!<this.lastFrame)this.clearSamples();
    if(Number.isFinite(this.lastTimestamp)&&(timestampMs<=this.lastTimestamp||timestampMs-this.lastTimestamp>2500||rendererFrame!<this.lastFrame)){
      this.windowStartedAt=timestampMs;this.windowStartFrame=rendererFrame!;this.lastTimestamp=timestampMs;this.lastFrame=rendererFrame!;return false;
    }
    if(!Number.isFinite(this.windowStartedAt)){this.windowStartedAt=timestampMs;this.windowStartFrame=rendererFrame!;}
    this.lastTimestamp=timestampMs;this.lastFrame=rendererFrame!;
    const elapsed=timestampMs-this.windowStartedAt;
    if(elapsed<1000)return false;
    const callsPerSecond=(rendererFrame!-this.windowStartFrame)*1000/elapsed;
    if(Number.isFinite(callsPerSecond)&&callsPerSecond>=0){this.samples[this.sampleCursor]=callsPerSecond;this.sampleCursor=(this.sampleCursor+1)%this.samples.length;this.sampleCount=Math.min(this.samples.length,this.sampleCount+1);}
    this.windowStartedAt=timestampMs;this.windowStartFrame=rendererFrame!;
    return true;
  }

  snapshot():RenderCallRateSnapshot {
    if(this.backend==='unavailable')return {backend:'unavailable',sampleCount:0,medianCallsPerSecond:null,p95CallsPerSecond:null};
    const sorted=Array.from(this.samples.slice(0,this.sampleCount)).sort((a,b)=>a-b);
    const percentile=(fraction:number):number|null=>{
      if(!sorted.length)return null;
      const index=(sorted.length-1)*fraction,low=Math.floor(index),high=Math.ceil(index);
      return sorted[low]+(sorted[high]-sorted[low])*(index-low);
    };
    return {backend:this.backend,sampleCount:this.sampleCount,medianCallsPerSecond:percentile(0.5),p95CallsPerSecond:percentile(0.95)};
  }
}
