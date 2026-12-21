// Camera coordinates: +X right, +Y down, +Z forward. Translation in mm.
// Columns of R are marker axes. Input points follow red, green, blue, magenta.
const corners = [[-1,-1],[1,-1],[1,1],[-1,1]];
const cross = ([a,b,c],[x,y,z]) => [b*z-c*y,c*x-a*z,a*y-b*x];
const unit = v => v.map(x => x / Math.hypot(...v));
const mix = (a,b,t) => a.map((x,i) => x + t*(b[i]-x));
function basis(a,b) {
  const x = unit(a), z = unit(cross(x,b));
  return [x,cross(z,x),z];
}

function solve(rows) {
  for (let i=0; i<8; i++) {
    let best=i;
    for (let j=i+1; j<8; j++)
      if (Math.abs(rows[j][i])>Math.abs(rows[best][i])) best=j;
    [rows[i],rows[best]]=[rows[best],rows[i]];
    const pivot=rows[i][i];
    if (Math.abs(pivot)<1e-9) return null;
    rows[i]=rows[i].map(v=>v/pivot);
    for (let j=0; j<8; j++) {
      if (j===i) continue;
      const factor=rows[j][i];
      rows[j]=rows[j].map((v,k)=>v-factor*rows[i][k]);
    }
  }
  return rows.map(r=>r[8]);
}

export function project({R,t}, [x,y,z], {fx,fy,cx,cy,k1=0,k2=0}) {
  const [X,Y,Z]=t.map((v,i)=>v+x*R[0][i]+y*R[1][i]+z*R[2][i]);
  if (Z<=0) return null;
  const r=(X*X+Y*Y)/(Z*Z), d=1+k1*r+k2*r*r;
  return [cx+fx*d*X/Z,cy+fy*d*Y/Z];
}

export function estimate(points, camera, side) {
  const {fx,fy,cx,cy,k1=0,k2=0}=camera;
  if (![fx,fy,cx,cy,k1,k2,side].every(Number.isFinite) ||
      Math.min(fx,fy,side)<=0 || points?.length!==4 ||
      !points.every(p=>p?.length===2 && p.every(Number.isFinite))) return null;
  const rows=[];
  for (let i=0; i<4; i++) {
    const [u,v]=points[i], [a,b]=points[(i+1)%4], [c,d]=points[(i+2)%4];
    if ((a-u)*(d-v)-(b-v)*(c-u)<100) return null;
    const U=(u-cx)/fx, V=(v-cy)/fy;
    let x=U,y=V;
    for (let n=0;n<8;n++) {
      const r=x*x+y*y, scale=1+k1*r+k2*r*r;
      if (scale<=0) return null;
      x=U/scale; y=V/scale;
    }
    const [X,Y]=corners[i];
    rows.push([X,Y,1,0,0,0,-x*X,-x*Y,x],[0,0,0,X,Y,1,-y*X,-y*Y,y]);
  }
  // Decompose normalized homography with a positive depth and metric scale.
  const h=solve(rows);
  if (!h) return null;
  const A=[h[0],h[3],h[6]], B=[h[1],h[4],h[7]];
  const depth=side/(Math.hypot(...A)+Math.hypot(...B));
  const pose={R:basis(A,B),t:[h[2]*depth,h[5]*depth,depth]};
  let sum=0;
  for (let i=0;i<4;i++) {
    const [x,y]=corners[i];
    const p=project(pose,[x*side/2,y*side/2,0],camera);
    if (!p) return null;
    sum+=(p[0]-points[i][0])**2+(p[1]-points[i][1])**2;
  }
  const rms=Math.sqrt(sum/4);
  return rms<=4 ? {...pose,rms} : null;
}

// Centroids assume one target against a neutral background.
export function detect({width,data}) {
  const bins=corners.map(()=>[0,0,0]);
  for (let i=0;i<data.length;i+=4) {
    const r=data[i],g=data[i+1],b=data[i+2];
    const id=r>Math.max(g,b)+55 ? 0 : g>Math.max(r,b)+45 ? 1 :
      b>Math.max(r,g)+55 ? 2 : Math.min(r,b)>g+55 ? 3 : -1;
    if (id<0) continue;
    const bin=bins[id];
    bin[0]+=(i/4)%width; bin[1]+=Math.floor(i/4/width); bin[2]++;
  }
  if (bins.some(b=>b[2]<12)) return null;
  return bins.map(([x,y,n])=>[x/n,y/n]);
}

export class Tracker {
  previous=null;
  update(frame,ms,camera,side) {
    const points=detect(frame);
    const raw=estimate(points,camera,side);
    const last=this.previous;
    if (!raw) { this.previous=null; return null; }
    let {R,t}=raw;
    if (last && ms>last.ms && ms-last.ms<180) {
      const weight=1-Math.exp((last.ms-ms)/35);
      const axes=R.map((v,i)=>mix(last.R[i],v,weight));
      if (Math.hypot(...cross(axes[0],axes[1]))>0.2) {
        R=basis(axes[0],axes[1]);
        t=mix(last.t,t,weight);
      }
    }
    return this.previous={ms,points,R,t,rawRmsPx:raw.rms};
  }
}
