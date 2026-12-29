export interface TrackedTip {x:number;y:number}

/** Local, light-weight feedback from the actual MediaPipe fingertips.
 * This is a tracking indicator, not a spell or hit verdict. No raw camera
 * images, extra WebGL geometry, particles, or networking. */
export class TrackedFingertipFeedback {
  private readonly root: HTMLDivElement;
  private readonly tips: HTMLSpanElement[]=[];
  private charged=false;
  constructor(){
    this.root=document.createElement('div');
    this.root.id='ps-tracked-fingertips';
    this.root.setAttribute('aria-hidden','true');
    this.root.style.cssText='position:fixed;inset:0;z-index:20;pointer-events:none;overflow:hidden;contain:layout paint style';
    for(let i=0;i<10;i++){
      const tip=document.createElement('span');
      tip.style.cssText='position:absolute;width:7px;height:7px;border:1px solid #b8d6e4;border-radius:50%;transform:translate(-50%,-50%);background:#33485580';
      tip.hidden=true;this.root.append(tip);this.tips.push(tip);
    }
    this.root.hidden=true;
    document.body.append(this.root);
  }
  setCharge(charged:boolean):void{
    if(this.charged===charged)return;
    this.charged=charged;
    for(const tip of this.tips){
      tip.style.background=charged?'#ffe6a0':'#33485580';
      tip.style.borderColor=charged?'#fff6cf':'#b8d6e4';
      tip.style.boxShadow=charged?'0 0 10px 4px #ffcc55a0':'none';
    }
  }
  update(left:readonly TrackedTip[]|null,right:readonly TrackedTip[]|null):void{
    let any=false;
    for(let i=0;i<10;i++){
      const p=i<5?left?.[i]:right?.[i-5],tip=this.tips[i];
      const valid=!!p&&Number.isFinite(p.x+p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1;
      tip.hidden=!valid;
      if(valid){tip.style.left=(p.x*100)+'%';tip.style.top=(p.y*100)+'%';any=true;}
    }
    this.root.hidden=!any;
  }
  clear():void{this.update(null,null);this.setCharge(false);}
  dispose():void{this.root.remove();}
}
