export type CameraPacingMode = 'normal' | 'tracker' | 'render' | 'contention';
export interface CameraRenderTiming {
  mode: CameraPacingMode;
  drawsPerSecond: number | null;
  submissionMs: number;
  drawGapMs: number;
}

/**
 * A slow detector is not proof that drawing is slow. In tracker-only mode,
 * yield a short window to pending inference (50–100ms between completions).
 * Use the longer 120–220ms window only when actual drawing is costly or a
 * long main loop gap follows a costly submitted draw. If both detector
 * latency and main-loop delay are severe, retain the old conservative
 * camera-first gap. In severe contention allow a draw between inference
 * jobs, or a bounded 700ms watchdog when the worker is still occupied.
 * Do not keep submitting draws on top of in-flight inference. Deadlines are
 * anchored to the last completed draw, never pushed forward by polls.
 */
export class CameraRenderPacer {
  private renderUntil=0;
  private trackerUntil=0;
  private contentionUntil=0;
  private mode:CameraPacingMode='normal';
  private lastDrawAt:number|null=null;
  private lastSubmissionMs=0;
  private lastDrawGapMs=0;
  private previousAllowed=false;
  private readonly recentDraws:number[]=[];

  allow(now:number,lastFrameMs:number,active:boolean,framePending=false,trackingMs=0,forceCombatDraw=false):boolean {
    if(!active){
      this.renderUntil=this.trackerUntil=this.contentionUntil=0;
      this.mode='normal';this.previousAllowed=true;
      return true;
    }
    // A blocked RAF alone can be camera/model work rather than render work.
    // Only attribute its gap to rendering when the last draw was costly.
    if(this.lastSubmissionMs>=80 && this.previousAllowed ||
       this.previousAllowed && lastFrameMs>=100 && this.lastSubmissionMs>=25){
      this.renderUntil=now+1500;
    }
    if(Number.isFinite(trackingMs)&&trackingMs>=180)this.trackerUntil=now+300;
    // Cheap synchronous submissions can still have expensive asynchronous
    // GPU/CPU contention. Both a late detector and a stalled main loop are
    // evidence; a slow detector alone must not throttle the view this far.
    if(trackingMs>=350 && (lastFrameMs>=100 || this.lastSubmissionMs>=80)){
      this.contentionUntil=now+1500;
    }
    this.mode=now<this.contentionUntil?'contention':now<this.renderUntil?'render':now<this.trackerUntil?'tracker':'normal';
    if(forceCombatDraw||this.mode==='normal'||this.lastDrawAt===null){
      this.previousAllowed=true;return true;
    }
    const min=this.mode==='contention'?110:this.mode==='render'?120:50;
    const max=this.mode==='contention'?700:this.mode==='render'?220:100;
    const elapsed=now-this.lastDrawAt;
    this.previousAllowed=elapsed>=min&&(!framePending||elapsed>=max);
    return this.previousAllowed;
  }

  rendered(now:number,startedAt=now):void {
    if(!Number.isFinite(now)||!Number.isFinite(startedAt))return;
    this.lastSubmissionMs=Math.max(0,now-startedAt);
    this.lastDrawGapMs=this.lastDrawAt===null?0:Math.max(0,now-this.lastDrawAt);
    this.lastDrawAt=now;
    this.recentDraws.push(now);
    while(this.recentDraws.length>120||this.recentDraws[0]<now-2000)this.recentDraws.shift();
  }

  /** Submitted scene draws, not GPU presentation FPS; entirely local. */
  getTiming(now:number):CameraRenderTiming {
    const recent=this.recentDraws.filter(at=>at>=now-2000&&at<=now);
    const span=recent.length>1?recent[recent.length-1]-recent[0]:0;
    const drawsPerSecond=this.lastDrawAt!==null&&now-this.lastDrawAt>=1000?0:
      span>0?1000*(recent.length-1)/span:null;
    return { mode:this.mode,drawsPerSecond,submissionMs:this.lastSubmissionMs,drawGapMs:this.lastDrawGapMs };
  }
}
