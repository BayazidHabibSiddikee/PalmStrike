/** Local replay presentation only. No recording or access to camera/mic. */
export class ReplayCaptureMode {
  private enabled=false;
  get active():boolean{return this.enabled;}
  toggle(isReplay:boolean):boolean {
    this.enabled=isReplay&&!this.enabled;
    return this.enabled;
  }
  /** First Escape restores controls rather than unexpectedly leaving replay. */
  restore():boolean{
    const was=this.enabled;this.enabled=false;return was;
  }
}
