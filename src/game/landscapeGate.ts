/** Gameplay orientation is a local presentation/input requirement. A desktop
 * browser can still be resized freely; a phone must turn sideways to fight. */
export interface OrientationState {
  coarse: boolean;
  touchPoints: number;
  screenWidth: number;
  screenHeight: number;
  width: number;
  height: number;
}

export function phoneNeedsLandscape(s:OrientationState):boolean {
  const shortSide=Math.min(s.screenWidth,s.screenHeight);
  return s.coarse && s.touchPoints>0 && shortSide>0 && shortSide<=820 &&
    Number.isFinite(s.width+s.height) && s.width<=s.height;
}

export function readOrientation(coarse=window.matchMedia('(pointer: coarse)').matches):OrientationState {
  return {coarse,
    touchPoints:navigator.maxTouchPoints||0,screenWidth:window.screen.width,screenHeight:window.screen.height,
    width:window.innerWidth,height:window.innerHeight};
}

/** Accessible rotate prompt. Start requests require a fresh Continue click
 * after rotating, so an orientation event alone cannot request webcam access.
 * Ongoing local/online play resumes on rotation, but online clocks remain
 * authoritative. Nothing tries to force screen orientation on iOS/browser. */
export class LandscapeGate {
  private pending:(()=>void)|null=null;
  private active=false;
  private preparing=false;
  private online=false;
  private disposed=false;
  private wasVisible=false;
  private previousFocus:HTMLElement|null=null;
  private readonly read:()=>OrientationState;
  private readonly overlay:HTMLDivElement;
  private readonly title:HTMLHeadingElement;
  private readonly summary:HTMLParagraphElement;
  private readonly proceed:HTMLButtonElement;
  private readonly cancel:HTMLButtonElement;

  constructor(private readonly exitMatch:()=>void, read?:()=>OrientationState){
    const pointer=window.matchMedia('(pointer: coarse)');
    this.read=read??(()=>readOrientation(pointer.matches));
    this.overlay=document.createElement('div');
    this.overlay.id='ps-landscape-gate';
    this.overlay.className='ps-landscape-gate';
    this.overlay.hidden=true;
    this.overlay.setAttribute('role','dialog');
    this.overlay.setAttribute('aria-modal','true');
    this.overlay.setAttribute('aria-labelledby','ps-landscape-heading');
    this.overlay.setAttribute('aria-describedby','ps-landscape-summary');
    this.overlay.innerHTML=`
      <div class="ps-landscape-card">
        <svg class="ps-landscape-icon" width="110" height="66" viewBox="0 0 110 66" aria-hidden="true">
          <rect x="8" y="10" width="94" height="46" rx="8" fill="none" stroke="currentColor" stroke-width="3"/>
          <path d="M18 26v14M91 29v8" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
          <path d="M43 33h24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
          <path d="M60 26l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
        </svg>
        <h2 id="ps-landscape-heading">Rotate your phone</h2>
        <p id="ps-landscape-summary">Turn your phone sideways to enter the arena.</p>
        <div class="ps-landscape-actions">
          <button id="ps-landscape-continue" type="button" class="ps-btn-primary" hidden>Continue</button>
          <button id="ps-landscape-cancel" type="button" class="ps-btn-secondary">Cancel</button>
        </div>
      </div>`;
    this.title=this.overlay.querySelector('#ps-landscape-heading')!;
    this.summary=this.overlay.querySelector('#ps-landscape-summary')!;
    this.proceed=this.overlay.querySelector('#ps-landscape-continue')!;
    this.cancel=this.overlay.querySelector('#ps-landscape-cancel')!;
    this.proceed.addEventListener('click',()=>this.continue());
    this.cancel.addEventListener('click',()=>this.dismiss());
    document.body.appendChild(this.overlay);
  }
  get needsLandscape():boolean {
    return !this.disposed&&phoneNeedsLandscape(this.read());
  }
  get visible():boolean{return this.wasVisible;}
  /** Return true when the caller may proceed synchronously. */
  require(action:()=>void):boolean {
    if(this.disposed)return false;
    if(this.pending)return false;
    if(!this.needsLandscape)return true;
    this.pending=action;
    this.render();
    return false;
  }
  sync(active:boolean,online:boolean,preparing=false):boolean {
    if(this.disposed)return false;
    this.active=active;this.online=online;this.preparing=preparing;
    const portrait=this.needsLandscape;
    this.render(portrait);
    return active&&portrait;
  }
  private continue():void {
    if(this.needsLandscape||!this.pending||this.disposed)return;
    const action=this.pending;
    this.pending=null;
    this.render();
    action();
  }
  dismiss():void {
    if(this.disposed)return;
    const leave=this.active||this.preparing;
    this.pending=null;
    this.active=this.preparing=false;
    this.render();
    if(leave)this.exitMatch();
  }
  cancelPending():void {
    this.pending=null;
    this.render();
  }
  private render(portrait=this.needsLandscape):void {
    const shown=!!this.pending||((this.active||this.preparing)&&portrait);
    if(shown!==this.wasVisible){
      const root=document.querySelector<HTMLElement>('#ps-ui-root');
      if(shown){
        this.previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
        if(root)root.inert=true;
        this.overlay.hidden=false;
      }else{
        this.overlay.hidden=true;
        if(root)root.inert=false;
        if(this.previousFocus?.isConnected)this.previousFocus.focus({preventScroll:true});
        this.previousFocus=null;
      }
      this.wasVisible=shown;
      if(shown)this.cancel.focus({preventScroll:true});
    }
    if(!shown)return;
    const title=portrait?'Rotate your phone':'Landscape ready';
    if(this.title.textContent!==title)this.title.textContent=title;
    const msg=portrait?(this.active&&this.online
      ? 'Turn your phone sideways. Your online match continues, but your controls are suspended.'
      : this.active?'Turn your phone sideways to resume. Your local match is paused.'
        : 'Turn your phone sideways to play. If needed, enable Auto-rotate in your phone settings.')
      : 'Ready to enter the arena.';
    if(this.summary.textContent!==msg)this.summary.textContent=msg;
    this.proceed.hidden=portrait||!this.pending;
    const cancelText=this.active?'Exit match':this.preparing?'Cancel setup':'Cancel';
    if(this.cancel.textContent!==cancelText)this.cancel.textContent=cancelText;
  }
  dispose():void {
    if(this.disposed)return;
    this.disposed=true;this.pending=null;this.active=this.preparing=false;
    const root=document.querySelector<HTMLElement>('#ps-ui-root');
    if(root&&this.wasVisible)root.inert=false;
    this.overlay.remove();this.wasVisible=false;
  }
}
