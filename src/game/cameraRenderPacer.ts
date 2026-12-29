/**
 * On devices already missing the frame budget badly, leave a short gap
 * between scene submissions for camera bitmap capture and worker results.
 * Only render frequency changes; simulation, input polling and network run
 * as usual. Normal devices never enter this mode.
 */
export class CameraRenderPacer {
  private slowUntil=0;
  private nextDrawAt=0;
  private drewLast=false;
  allow(now:number,lastFrameMs:number,active:boolean,framePending=false,trackingMs=0):boolean {
    if(!active){this.slowUntil=this.nextDrawAt=0;this.drewLast=true;return true;}
    if(lastFrameMs>=100||trackingMs>=180){
      if(now>=this.slowUntil || this.drewLast) this.nextDrawAt=Math.max(this.nextDrawAt,now+220);
      this.slowUntil=now+1500;
    }
    // Let a pending capture finish before another expensive draw, but
    // cap the extra wait so a broken camera cannot starve the renderer.
    const waiting=framePending&&now<this.slowUntil&&now<this.nextDrawAt+180;
    this.drewLast=now>=this.nextDrawAt&&!waiting;
    return this.drewLast;
  }
  rendered(now:number):void {
    this.nextDrawAt=now<this.slowUntil?now+220:now;
  }
}
