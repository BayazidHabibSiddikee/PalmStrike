export interface WorkbenchPerformanceSample {
  timeMs:number;
  markerDetectionMs:number;
  squareDetectionMs:number|null;
  checkerboardDetectionMs:number|null;
  processedFps:number;
  displayFps:number;
  observedVideoFps:number|null;
  missedVideoCallbacks:number|null;
}

/** Bounded performance trace; values are scoped to this diagnostic workbench. */
export class WorkbenchPerformanceHistory {
  private readonly items:WorkbenchPerformanceSample[]=[];
  constructor(private readonly limit=120){}
  clear():void {this.items.length=0;}
  push(sample:WorkbenchPerformanceSample):void {
    this.items.push(sample);
    if(this.items.length>this.limit)this.items.splice(0,this.items.length-this.limit);
  }
  get():readonly WorkbenchPerformanceSample[]{return this.items;}
  snapshot():WorkbenchPerformanceSample[]{return this.items.slice();}
}
