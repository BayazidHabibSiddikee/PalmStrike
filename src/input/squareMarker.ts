import type { MarkerWeaponId } from './weaponMarker.ts';

type Point = { x:number; y:number };
export interface SquareMarkerCorrespondence { objectX:number; objectY:number; pixelX:number; pixelY:number }
export interface SquareMarker { weaponId:MarkerWeaponId; corners:[Point,Point,Point,Point]; errors:number; posePoints?:SquareMarkerCorrespondence[] }
export interface SquareMarkerDetectorOptions {
  minContrast:number;
  minBoundsArea:number;
  maxBoundsAreaFraction:number;
  minComponentPixels:number;
  minBorderCellVotes:number;
  maxPayloadErrors:number;
  minPayloadMargin:number;
  poseLandmarkCount:number;
}
export const DEFAULT_SQUARE_MARKER_OPTIONS:Readonly<SquareMarkerDetectorOptions>=Object.freeze({minContrast:75,minBoundsArea:400,maxBoundsAreaFraction:0.7,
  minComponentPixels:80,minBorderCellVotes:19,maxPayloadErrors:1,minPayloadMargin:2,poseLandmarkCount:8});
const patterns:ReadonlyArray<readonly [MarkerWeaponId,readonly number[]]>=[
  ['chevalier_sword',[0,1,7,9,14]], ['soulsucker_sword',[0,2,5,11,13,15]],
];
const directions=Array.from({length:16},(_,i)=>({x:Math.cos(i*Math.PI/8),y:Math.sin(i*Math.PI/8)}));
const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);

function readGray(gray:Uint8Array,width:number,height:number,x:number,y:number):number|null {
  if(x<0||y<0||x>=width-1||y>=height-1)return null;
  const x0=Math.floor(x),y0=Math.floor(y),fx=x-x0,fy=y-y0;
  const top=gray[y0*width+x0]*(1-fx)+gray[y0*width+x0+1]*fx;
  const bottom=gray[(y0+1)*width+x0]*(1-fx)+gray[(y0+1)*width+x0+1]*fx;
  return top*(1-fy)+bottom*fy;
}

/** Reduce extrema from a connected component to four ordered convex corners. */
function componentCorners(queue:Int32Array,count:number,width:number):Point[] | null {
  const extrema:Point[]=directions.map(()=>({x:0,y:0})), scores=directions.map(()=>-Infinity);
  for(let i=0;i<count;i++){
    const x=queue[i]%width,y=Math.floor(queue[i]/width);
    for(let d=0;d<directions.length;d++){
      const score=x*directions[d].x+y*directions[d].y;
      if(score>scores[d]){scores[d]=score;extrema[d]={x,y};}
    }
  }
  const points=extrema.sort((a,b)=>a.x-b.x||a.y-b.y).filter((p,i,a)=>i===0||p.x!==a[i-1].x||p.y!==a[i-1].y);
  if(points.length<4)return null;
  const lower:Point[]=[],upper:Point[]=[];
  for(const p of points){while(lower.length>=2 && cross(lower[lower.length-2],lower[lower.length-1],p)<=0)lower.pop();lower.push(p);}
  for(let i=points.length-1;i>=0;i--){const p=points[i];while(upper.length>=2 && cross(upper[upper.length-2],upper[upper.length-1],p)<=0)upper.pop();upper.push(p);}
  lower.pop();upper.pop();const hull=lower.concat(upper);
  if(hull.length<4)return null;
  while(hull.length>4){
    let remove=0,minimum=Infinity;
    for(let i=0;i<hull.length;i++){const area=Math.abs(cross(hull[(i+hull.length-1)%hull.length],hull[i],hull[(i+1)%hull.length]));if(area<minimum){minimum=area;remove=i;}}
    hull.splice(remove,1);
  }
  if(hull.some((p,i)=>Math.hypot(p.x-hull[(i+1)%4].x,p.y-hull[(i+1)%4].y)<10))return null;
  let start=0;for(let i=1;i<4;i++)if(hull[i].x+hull[i].y<hull[start].x+hull[start].y)start=i;
  return [0,1,2,3].map(i=>hull[(start+i)%4]);
}

/** Experimental square fiducial detector. Returns raw, unmirrored image corners
 * in marker order. Rejects ambiguous payloads and degenerate quads. */
export class SquareMarkerDetector {
  private readonly gray:Uint8Array;
  private readonly visited:Uint8Array;
  private readonly queue:Int32Array;
  readonly options:Readonly<SquareMarkerDetectorOptions>;
  constructor(readonly width=320,readonly height=240,options:Partial<SquareMarkerDetectorOptions>={}) {
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<16||height<16||width*height>16_777_216)throw new Error('Invalid square marker image dimensions.');
    this.options=Object.freeze({...DEFAULT_SQUARE_MARKER_OPTIONS,...options});
    const o=this.options;
    if(!Number.isInteger(o.minContrast)||o.minContrast<0||o.minContrast>255||!Number.isFinite(o.minBoundsArea)||o.minBoundsArea<1||o.minBoundsArea>width*height||
      !Number.isFinite(o.maxBoundsAreaFraction)||o.maxBoundsAreaFraction<=0||o.maxBoundsAreaFraction>1||
      !Number.isInteger(o.minComponentPixels)||o.minComponentPixels<4||o.minComponentPixels>width*height||
      !Number.isInteger(o.minBorderCellVotes)||o.minBorderCellVotes<0||o.minBorderCellVotes>20||
      !Number.isInteger(o.maxPayloadErrors)||o.maxPayloadErrors<0||o.maxPayloadErrors>3||
      !Number.isInteger(o.minPayloadMargin)||o.minPayloadMargin<1||o.minPayloadMargin>16||
      !Number.isInteger(o.poseLandmarkCount)||o.poseLandmarkCount<0||o.poseLandmarkCount>8)throw new Error('Invalid square marker detector thresholds.');
    this.gray=new Uint8Array(width*height);this.visited=new Uint8Array(width*height);this.queue=new Int32Array(width*height);
  }
  detect(rgba:Uint8ClampedArray):SquareMarker | null {
    return this.detectAll(rgba,1)[0]??null;
  }
  /** Find separated coded components, ordered by payload certainty then image area. */
  detectAll(rgba:Uint8ClampedArray,maxMarkers=2):SquareMarker[] {
    const {width:w,height:h,gray,visited,queue}=this,o=this.options;
    const limit=Number.isFinite(maxMarkers)?Math.max(0,Math.min(8,Math.floor(maxMarkers))):0;
    if(rgba.length!==w*h*4 || limit===0)return [];
    let low=255,high=0;
    for(let i=0;i<gray.length;i++){const v=(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])>>2;gray[i]=v;low=Math.min(low,v);high=Math.max(high,v);}
    if(high-low<o.minContrast)return [];
    const threshold=(low+high)/2;visited.fill(0);
    const found:Array<{marker:SquareMarker;area:number}>=[];
    for(let start=0;start<gray.length;start++){
      if(visited[start] || gray[start]>=threshold)continue;
      let head=0,tail=0;queue[tail++]=start;visited[start]=1;
      let minX=w,maxX=0,minY=h,maxY=0;
      while(head<tail){
        const idx=queue[head++],x=idx%w,y=Math.floor(idx/w);
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
        if(x>0 && !visited[idx-1] && gray[idx-1]<threshold){visited[idx-1]=1;queue[tail++]=idx-1;}
        if(x+1<w && !visited[idx+1] && gray[idx+1]<threshold){visited[idx+1]=1;queue[tail++]=idx+1;}
        if(y>0 && !visited[idx-w] && gray[idx-w]<threshold){visited[idx-w]=1;queue[tail++]=idx-w;}
        if(y+1<h && !visited[idx+w] && gray[idx+w]<threshold){visited[idx+w]=1;queue[tail++]=idx+w;}
      }
      const area=(maxX-minX)*(maxY-minY);
      if(area<o.minBoundsArea || area>w*h*o.maxBoundsAreaFraction || tail<o.minComponentPixels || minX===0 || minY===0 || maxX===w-1 || maxY===h-1)continue;
      const corners=componentCorners(queue,tail,w);if(!corners)continue;
      const [p0,p1,p2,p3]=corners;
      // Unit-square projective transform, including perspective (not bilinear interpolation).
      const dx1=p1.x-p2.x,dx2=p3.x-p2.x,dx3=p0.x-p1.x+p2.x-p3.x;
      const dy1=p1.y-p2.y,dy2=p3.y-p2.y,dy3=p0.y-p1.y+p2.y-p3.y;
      const den=dx1*dy2-dx2*dy1;if(Math.abs(den)<1e-6)continue;
      const g=(dx3*dy2-dx2*dy3)/den, k=(dx1*dy3-dx3*dy1)/den;
      const a=p1.x-p0.x+g*p1.x,b=p3.x-p0.x+k*p3.x;
      const c=p1.y-p0.y+g*p1.y,d=p3.y-p0.y+k*p3.y;
      const map=(u:number,v:number):Point|null=>{
        const z=g*u+k*v+1;if(z<=0)return null;
        const x=(a*u+b*v+p0.x)/z,y=(c*u+d*v+p0.y)/z;
        return Number.isFinite(x)&&Number.isFinite(y)?{x,y}:null;
      };
      const dark=(u:number,v:number)=>{
        const point=map(u,v);if(!point)return false;
        const x=Math.round(point.x),y=Math.round(point.y);
        return x>=0 && x<w && y>=0 && y<h && gray[y*w+x]<threshold;
      };
      let border=0;for(let y=0;y<6;y++)for(let x=0;x<6;x++)if(x===0||x===5||y===0||y===5)border+=Number(dark((x+0.5)/6,(y+0.5)/6));
      if(border<o.minBorderCellVotes)continue;
      let winner:SquareMarker | null=null,winnerTurn=0,second=Infinity;
      for(let turn=0;turn<4;turn++)for(const [id,bits] of patterns){
        let errors=0;
        for(let y=0;y<4;y++)for(let x=0;x<4;x++){
          let u=(x+1.5)/6,v=(y+1.5)/6;
          for(let t=0;t<turn;t++)[u,v]=[1-v,u];
          if(dark(u,v)!==bits.includes(y*4+x))errors++;
        }
        if(!winner || errors<winner.errors){if(winner)second=Math.min(second,winner.errors);winner={weaponId:id,corners:[0,1,2,3].map(i=>corners[(i+turn)%4]) as [Point,Point,Point,Point],errors};winnerTurn=turn;}
        else second=Math.min(second,errors);
      }
      if(winner && winner.errors<=o.maxPayloadErrors && second-winner.errors>=o.minPayloadMargin){
        const bits=patterns.find(([id])=>id===winner!.weaponId)![1];
        const cellDark=(row:number,column:number)=>row===0||row===5||column===0||column===5||bits.includes((row-1)*4+column-1);
        const imagePoint=(u:number,v:number)=>{for(let turn=0;turn<winnerTurn;turn++)[u,v]=[1-v,u];return map(u,v);};
        const candidates:Array<{u:number;v:number;point:Point}> = [];
        const addBoundary=(row:number,column:number,otherRow:number,otherColumn:number,u:number,v:number)=>{
          if(cellDark(row,column)===cellDark(otherRow,otherColumn))return;
          const before=imagePoint((column+0.5)/6,(row+0.5)/6),after=imagePoint((otherColumn+0.5)/6,(otherRow+0.5)/6);
          if(!before||!after)return;
          let crossing:Point|null=null,bestDistance=Infinity,previousT=0.05,previous=readGray(gray,w,h,before.x+(after.x-before.x)*previousT,before.y+(after.y-before.y)*previousT);
          if(previous===null)return;
          for(let step=1;step<=24;step++){
            const t=0.05+step*0.9/24,value=readGray(gray,w,h,before.x+(after.x-before.x)*t,before.y+(after.y-before.y)*t);
            if(value===null)return;
            if((previous<threshold)!==(value<threshold)){
              const distance=Math.abs((previousT+t)*0.5-0.5);
              if(distance<bestDistance){
                const fraction=Math.abs(value-previous)>1e-6?Math.max(0,Math.min(1,(threshold-previous)/(value-previous))):0.5;
                const refinedT=previousT+(t-previousT)*fraction;
                crossing={x:before.x+(after.x-before.x)*refinedT,y:before.y+(after.y-before.y)*refinedT};bestDistance=distance;
              }
            }
            previous=value;previousT=t;
          }
          if(crossing)candidates.push({u,v,point:crossing});
        };
        for(let row=0;row<6;row++)for(let column=0;column<6;column++){
          if(column<5)addBoundary(row,column,row,column+1,(column+1)/6,(row+0.5)/6);
          if(row<5)addBoundary(row,column,row+1,column,(column+0.5)/6,(row+1)/6);
        }
        const chosen:typeof candidates=[];
        while(candidates.length&&chosen.length<o.poseLandmarkCount){
          let best=0,bestSpread=-Infinity;
          for(let i=0;i<candidates.length;i++){
            const candidate=candidates[i];
            const spread=chosen.length?Math.min(...chosen.map(point=>Math.hypot(candidate.u-point.u,candidate.v-point.v)))
              :Math.hypot(candidate.u-0.5,candidate.v-0.5);
            if(spread>bestSpread){bestSpread=spread;best=i;}
          }
          chosen.push(candidates.splice(best,1)[0]);
        }
        winner.posePoints=chosen.map(({u,v,point})=>({objectX:(u-0.5)*0.072,objectY:(v-0.5)*0.072,pixelX:point.x,pixelY:point.y}));
        found.push({marker:winner,area});found.sort((a,b)=>a.marker.errors-b.marker.errors||b.area-a.area);if(found.length>limit)found.pop();
      }
    }
    return found.map(item=>item.marker);
  }
}
