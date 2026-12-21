import type { MarkerWeaponId } from './weaponMarker.ts';

type Point = { x:number; y:number };
export interface SquareMarker { weaponId:MarkerWeaponId; corners:[Point,Point,Point,Point]; errors:number }
const patterns:ReadonlyArray<readonly [MarkerWeaponId,readonly number[]]>=[
  ['chevalier_sword',[0,1,7,9,14]], ['soulsucker_sword',[0,2,5,11,13,15]],
];

/** Experimental square fiducial detector. Returns raw, unmirrored image corners
 * in marker order. Rejects ambiguous payloads and highly rotated/skewed quads. */
export class SquareMarkerDetector {
  private readonly gray:Uint8Array;
  private readonly visited:Uint8Array;
  private readonly queue:Int32Array;
  constructor(readonly width=320,readonly height=240) {
    this.gray=new Uint8Array(width*height);this.visited=new Uint8Array(width*height);this.queue=new Int32Array(width*height);
  }
  detect(rgba:Uint8ClampedArray):SquareMarker | null {
    const {width:w,height:h,gray,visited,queue}=this;
    if(rgba.length!==w*h*4)return null;
    let low=255,high=0;
    for(let i=0;i<gray.length;i++){const v=(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])>>2;gray[i]=v;low=Math.min(low,v);high=Math.max(high,v);}
    if(high-low<75)return null;
    const threshold=(low+high)/2;visited.fill(0);
    let best:SquareMarker | null=null, bestArea=0;
    for(let start=0;start<gray.length;start++){
      if(visited[start] || gray[start]>=threshold)continue;
      let head=0,tail=0;queue[tail++]=start;visited[start]=1;
      let minX=w,maxX=0,minY=h,maxY=0;
      const corners:Point[]=[{x:0,y:0},{x:0,y:0},{x:0,y:0},{x:0,y:0}];
      const scores=[Infinity,-Infinity,-Infinity,Infinity];
      while(head<tail){
        const idx=queue[head++],x=idx%w,y=Math.floor(idx/w);
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
        const sum=x+y,diff=x-y;
        if(sum<scores[0]){scores[0]=sum;corners[0]={x,y};} if(diff>scores[1]){scores[1]=diff;corners[1]={x,y};}
        if(sum>scores[2]){scores[2]=sum;corners[2]={x,y};} if(diff<scores[3]){scores[3]=diff;corners[3]={x,y};}
        if(x>0 && !visited[idx-1] && gray[idx-1]<threshold){visited[idx-1]=1;queue[tail++]=idx-1;}
        if(x+1<w && !visited[idx+1] && gray[idx+1]<threshold){visited[idx+1]=1;queue[tail++]=idx+1;}
        if(y>0 && !visited[idx-w] && gray[idx-w]<threshold){visited[idx-w]=1;queue[tail++]=idx-w;}
        if(y+1<h && !visited[idx+w] && gray[idx+w]<threshold){visited[idx+w]=1;queue[tail++]=idx+w;}
      }
      const area=(maxX-minX)*(maxY-minY);
      if(area<400 || area>w*h*0.7 || tail<80 || minX===0 || minY===0 || maxX===w-1 || maxY===h-1)continue;
      if(corners.some((p,i)=>corners.some((q,j)=>i!==j && Math.hypot(p.x-q.x,p.y-q.y)<10)))continue;
      const [p0,p1,p2,p3]=corners;
      // Unit-square projective transform, including perspective (not bilinear interpolation).
      const dx1=p1.x-p2.x,dx2=p3.x-p2.x,dx3=p0.x-p1.x+p2.x-p3.x;
      const dy1=p1.y-p2.y,dy2=p3.y-p2.y,dy3=p0.y-p1.y+p2.y-p3.y;
      const den=dx1*dy2-dx2*dy1;if(Math.abs(den)<1e-6)continue;
      const g=(dx3*dy2-dx2*dy3)/den, k=(dx1*dy3-dx3*dy1)/den;
      const a=p1.x-p0.x+g*p1.x,b=p3.x-p0.x+k*p3.x;
      const c=p1.y-p0.y+g*p1.y,d=p3.y-p0.y+k*p3.y;
      const dark=(u:number,v:number)=>{
        const z=g*u+k*v+1;if(z<=0)return false;
        const x=Math.round((a*u+b*v+p0.x)/z),y=Math.round((c*u+d*v+p0.y)/z);
        return x>=0 && x<w && y>=0 && y<h && gray[y*w+x]<threshold;
      };
      let border=0;for(let y=0;y<6;y++)for(let x=0;x<6;x++)if(x===0||x===5||y===0||y===5)border+=Number(dark((x+0.5)/6,(y+0.5)/6));
      if(border<19)continue;
      let winner:SquareMarker | null=null,second=Infinity;
      for(let turn=0;turn<4;turn++)for(const [id,bits] of patterns){
        let errors=0;
        for(let y=0;y<4;y++)for(let x=0;x<4;x++){
          let u=(x+1.5)/6,v=(y+1.5)/6;
          for(let t=0;t<turn;t++)[u,v]=[1-v,u];
          if(dark(u,v)!==bits.includes(y*4+x))errors++;
        }
        if(!winner || errors<winner.errors){if(winner)second=Math.min(second,winner.errors);winner={weaponId:id,corners:[0,1,2,3].map(i=>corners[(i+turn)%4]) as [Point,Point,Point,Point],errors};}
        else second=Math.min(second,errors);
      }
      if(winner && winner.errors<=1 && second-winner.errors>=2 && area>bestArea){best=winner;bestArea=area;}
    }
    return best;
  }
}
