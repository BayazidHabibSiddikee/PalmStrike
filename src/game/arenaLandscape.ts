import * as THREE from 'three';

export type LandscapeKind='mountain'|'shrine';
const TAU=Math.PI*2;
const GROUND=-.075;
export const LANDSCAPE_TEXTURE_SIZE=256;
export const LANDSCAPE_MAX_TRIANGLES=54000;
export const LANDSCAPE_MAX_BATCHES=48;

function rng(seed:number){let v=seed>>>0;return ()=>{v=(Math.imul(v,1664525)+1013904223)>>>0;return v/4294967296;};}
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
function noise(x:number,y:number){const n=Math.imul(x,374761393)+Math.imul(y,668265263);return ((Math.imul(n^(n>>>13),1274126177)^(n>>>16))>>>0)/4294967295;}
const smooth=(t:number)=>t*t*(3-2*t);
function tileNoise(x:number,y:number,cells:number){
  const xx=x*cells,yy=y*cells,i=Math.floor(xx),j=Math.floor(yy),u=smooth(xx-i),v=smooth(yy-j);
  const at=(a:number,b:number)=>noise((a+cells)%cells,(b+cells)%cells);
  return (at(i,j)*(1-u)+at(i+1,j)*u)*(1-v)+(at(i,j+1)*(1-u)+at(i+1,j+1)*u)*v;
}
export function landscapePbrPixels(kind:LandscapeKind,size=LANDSCAPE_TEXTURE_SIZE,surface:'paving'|'rock'='paving'){
  if(!Number.isInteger(size)||size<64||size>512)throw new RangeError('Invalid landscape texture size');
  const color=new Uint8Array(size*size*4),normal=new Uint8Array(size*size*4),rough=new Uint8Array(size*size*4);
  const h=new Float32Array(size*size),isRock=surface==='rock',base=isRock?[210,208,206]:kind==='mountain'?[125,116,115]:[200,204,198];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/size,v=(y+.5)/size;
    const yy=v*4,xx=u*4+(Math.floor(yy)%2)*.5;
    const grout=Math.min(xx%1,1-xx%1,yy%1,1-yy%1);
    const edge=isRock?1:smooth(clamp((grout-.018)/.035));
    const broad=tileNoise(u,v,8)-.5,detail=tileNoise(u,v,29)-.5,micro=noise(x,y)-.5;
    const block=noise(Math.floor(xx)%4,Math.floor(yy));
    const vein=kind==='shrine'?Math.pow(.5+.5*Math.sin(TAU*(u*3+v*2+broad*.85+detail*.12)),20):0;
    const strata=.5+.5*Math.sin(TAU*(v*6+u*2+broad*.8+detail*.26));
    const intensity=isRock?.76+.38*broad+.18*detail+.11*micro+.15*strata:.79+.24*block+.24*broad+.12*detail+.06*micro-.16*vein;
    const i=y*size+x,o=i*4;
    h[i]=isRock?.44+.21*broad+.17*detail+.07*micro+.09*strata:.035+(kind==='mountain'?.75:.56)*edge+(kind==='mountain'?.08:.034)*broad+(kind==='mountain'?.055:.022)*detail+.015*micro-.016*vein;
    for(let c=0;c<3;c++)color[o+c]=Math.round(base[c]*intensity*(.44+.56*edge));
    color[o+3]=rough[o+3]=normal[o+3]=255;
    const r=Math.round(255*clamp((isRock?.88:kind==='mountain'?.84:.58)+.12*detail+.12*(1-edge)));
    rough[o]=rough[o+1]=rough[o+2]=r;
  }
  const get=(x:number,y:number)=>h[((y+size)%size)*size+(x+size)%size];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const dx=(get(x+1,y)-get(x-1,y))*1.4,dy=(get(x,y+1)-get(x,y-1))*1.4;
    const length=Math.hypot(dx,dy,1),i=(y*size+x)*4;
    normal[i]=Math.round((.5-.5*dx/length)*255);
    normal[i+1]=Math.round((.5-.5*dy/length)*255);
    normal[i+2]=Math.round((.5+.5/length)*255);
  }
  return {color,normal,rough};
}
function dataTexture(bytes:Uint8Array,color:boolean):THREE.DataTexture{
  const t=new THREE.DataTexture(bytes,LANDSCAPE_TEXTURE_SIZE,LANDSCAPE_TEXTURE_SIZE);
  t.colorSpace=color?THREE.SRGBColorSpace:THREE.NoColorSpace;
  t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(2,2);
  t.minFilter=THREE.LinearMipmapLinearFilter;t.magFilter=THREE.LinearFilter;t.generateMipmaps=true;
  t.needsUpdate=true;return t;
}

/** Soft chipped edge on a modular block. All transforms are normalized to 1m. */
function beveledBlock(){
  const shape=new THREE.Shape();shape.moveTo(-.43,-.43);shape.lineTo(.43,-.43);
  shape.lineTo(.43,.43);shape.lineTo(-.43,.43);shape.closePath();
  const g=new THREE.ExtrudeGeometry(shape,{depth:.86,steps:1,bevelEnabled:true,bevelSize:.07,bevelThickness:.07,bevelSegments:1,curveSegments:1});
  g.center();return g;
}
/** Multi-slope mountain mesh. Deliberate irregular crest and strata, not a cone. */
export function landscapeRidge(variant:number){
  const rand=rng(6937+variant*997),verts:number[]=[],colors:number[]=[],indices:number[]=[];
  const sides=16,levels=[0,.18,.42,.67,.86,1],rings=[1,.97,.88,.70,.52,.28];
  const angleNoise=Array.from({length:sides},()=>.76+rand()*.45);
  for(let l=0;l<levels.length;l++)for(let k=0;k<sides;k++){
    const a=k*TAU/sides,r=rings[l]*angleNoise[k]*(.89+rand()*.22);
    const y=levels[l]+(l===0?0:(rand()-.5)*.11);
    verts.push(Math.cos(a)*r+.14*levels[l]*Math.sin(variant+1),y,Math.sin(a)*r+.14*levels[l]);
    const tint=.61+rand()*.24+.2*levels[l];
    colors.push(tint,tint*.99,Math.min(1,tint*1.06));
    if(l>0){const j=(k+1)%sides,a0=(l-1)*sides+k,b0=(l-1)*sides+j,c=l*sides+k,d=l*sides+j;
      indices.push(a0,c,b0,b0,c,d);}
  }
  const crest=verts.length/3;verts.push(.14*Math.sin(variant+1),1.035,.14);colors.push(.98,.99,1);
  for(let k=0;k<sides;k++)indices.push((levels.length-1)*sides+k,crest,(levels.length-1)*sides+(k+1)%sides);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const uv:number[]=[];for(let i=0;i<verts.length;i+=3)uv.push(.5+verts[i]*.5,verts[i+1]);
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}

/** Overlapping, eroded alpine massifs with multiple summits. A bounded
 * heightfield creates ridgelines and valleys rather than repeated spikes. */
export function landscapeMassif(variant:number){
  const n=15,verts:number[]=[],color:number[]=[],indices:number[]=[];
  const rand=rng(0xf231+variant*71),centers=Array.from({length:3},(_,i)=>({
    x:(i-1)*.46+(rand()-.5)*.24,z:(rand()-.5)*.77,h:.76+rand()*.24}));
  let max=0;
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=i/(n-1)*2-1,z=j/(n-1)*2-1,r=Math.hypot(x,z);
    const edge=clamp(1-r*.96);
    const peak=Math.max(...centers.map(c=>c.h*Math.exp(-((x-c.x)**2*3.7+(z-c.z)**2*4.2))));
    const veins=.16*Math.abs(Math.sin(7*x+variant+3*z)*Math.cos(6*z-2*x));
    const broad=.35*edge+.85*peak*Math.pow(edge,.55);
    const y=Math.max(0,broad+edge*(veins+(rand()-.5)*.11));
    verts.push(x,y,z);max=Math.max(max,y);
    const tint=.51+.30*y+.10*rand();
    color.push(tint,tint*.99,Math.min(1,tint*1.11));
    if(i<n-1&&j<n-1){const a=j*n+i;indices.push(a,a+n,a+1,a+1,a+n,a+n+1);}
  }
  for(let i=1;i<verts.length;i+=3)verts[i]/=max;
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  g.setAttribute('color',new THREE.Float32BufferAttribute(color,3));
  const uv:number[]=[];for(let i=0;i<verts.length;i+=3)uv.push(.5+verts[i]*.5,.5+verts[i+2]*.5);
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}

// Hip roof profile: flat eaves curling upward, converging to a long ridge.
function hipRoof(){
  const verts:number[]=[],indices:number[]=[];
  const levels=[[.5,0,.5],[.47,.12,.46],[.32,.55,.30],[.18,.89,.12],[.16,1,.025]];
  for(let k=0;k<levels.length;k++){
    const [w,y,d]=levels[k];for(const [x,z] of [[-w,-d],[w,-d],[w,d],[-w,d]])verts.push(x,y,z);
    if(k)for(let j=0;j<4;j++){const a=(k-1)*4+j,b=(k-1)*4+(j+1)%4,c=k*4+j,e=k*4+(j+1)%4;indices.push(a,c,b,b,c,e);}
  }
  indices.push(16,18,17,16,19,18);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));g.setIndex(indices);g.computeVertexNormals();g.computeBoundingSphere();return g;
}
interface Part{geometry:THREE.BufferGeometry;material:THREE.MeshStandardMaterial;label:string;shadow:boolean;matrices:THREE.Matrix4[];colors:THREE.Color[]}
export interface LandscapeArt {
  group:THREE.Group;meshes:THREE.InstancedMesh[];textures:THREE.DataTexture[];
  floor:THREE.MeshStandardMaterial;dispose:()=>void;
}

/** Runtime authored scenery. Compact, seeded batches share geometry and PBR
 * textures; collision, portals, ring and arena IDs are unchanged. */
export function buildArenaLandscape(kind:LandscapeKind,ringRadius:number):LandscapeArt {
  if(!Number.isFinite(ringRadius)||ringRadius<4||ringRadius>7)throw new RangeError('Unsupported ring');
  const mountain=kind==='mountain',random=rng(mountain?0x5a2f48:0x8e2c91),group=new THREE.Group();
  group.name=mountain?'Sakura Ridge art':'Jade Cloud Terrace art';
  const maps=landscapePbrPixels(kind),rockMaps=landscapePbrPixels(kind,LANDSCAPE_TEXTURE_SIZE,'rock');
  const textures=[dataTexture(maps.color,true),dataTexture(maps.normal,false),dataTexture(maps.rough,false),
    dataTexture(rockMaps.color,true),dataTexture(rockMaps.normal,false),dataTexture(rockMaps.rough,false)];
  for(const t of textures.slice(3))t.repeat.set(4,4);
  const mats:THREE.MeshStandardMaterial[]=[];
  const mat=(name:string,color:number,roughness:number,metalness=0,emissive?:number)=>{const m=new THREE.MeshStandardMaterial({name,color,roughness,metalness,
    emissive:emissive??0,emissiveIntensity:emissive===undefined?0:1.55});mats.push(m);return m;};
  const stone=mat(mountain?'Weathered granite':'Aged ivory masonry',mountain?0xd5d0c9:0xffffff,1);
  stone.map=textures[0];stone.normalMap=textures[1];stone.roughnessMap=textures[2];stone.normalScale.set(.62,.62);
  const floor=stone.clone();floor.name=mountain?'Sakura stone pavers':'Jade marble paving';mats.push(floor);
  const trim=mat('Weathered edge stone',mountain?0x665b61:0xb2c9c3,.83);
  const wood=mat('Old lacquered timber',mountain?0x673c34:0x42625e,.72);
  const lacquer=mat('Vermilion lacquer',0xa33a30,.59);
  const roof=mat('Layered roof / jade cornice',mountain?0x333b43:0x2d7775,.59,.08);
  const accent=mat('Antique copper ornament',mountain?0xbc713d:0xbfa36b,.46,.63);
  const plaster=mat('Warm paper / carved panels',mountain?0xe2c9ad:0xe4ebdc,.85);
  const leaves=mat('Vegetation canopy',0xffffff,.95);
  const rock=mat('Weathered layered rock',0xffffff,1);rock.vertexColors=true;
  rock.map=textures[3];rock.normalMap=textures[4];rock.roughnessMap=textures[5];rock.normalScale.set(.86,.86);
  const glass=mat('Lantern core',mountain?0xffbd66:0x89f5db,.54,0,mountain?0xffa34d:0x43d8ba);
  const block=beveledBlock(),cylinder=new THREE.CylinderGeometry(.43,.5,1,12),
    branch=new THREE.CylinderGeometry(.29,.5,1,7),sphere=new THREE.IcosahedronGeometry(1,1),
    ridge=[0,1,2].map(landscapeRidge),massif=[0,1,2].map(landscapeMassif),hip=hipRoof(),
    flute=new THREE.CylinderGeometry(.43,.48,1,32,2),orb=new THREE.OctahedronGeometry(1,0);
  const cp=sphere.attributes.position;for(let i=0;i<cp.count;i++){const x=cp.getX(i),y=cp.getY(i),z=cp.getZ(i);const v=.88+.14*Math.sin(x*9+z*3)*Math.cos(y*6);cp.setXYZ(i,x*v,y*v,z*v);}sphere.computeBoundingSphere();
  const fp=flute.attributes.position;for(let i=0;i<fp.count;i++){const x=fp.getX(i),z=fp.getZ(i),r=1-.065*Math.cos(Math.atan2(z,x)*8);fp.setXYZ(i,x*r,fp.getY(i),z*r);}flute.computeVertexNormals();flute.computeBoundingSphere();
  const geometries=[block,cylinder,branch,sphere,...ridge,...massif,hip,flute,orb];const parts=new Map<string,Part>();
  const d=new THREE.Object3D(),color=new THREE.Color(),up=new THREE.Vector3(0,1,0);
  function part(g:THREE.BufferGeometry,m:THREE.MeshStandardMaterial,label:string,shadow:boolean,
    x:number,y:number,z:number,sx:number,sy:number,sz:number,yaw=0,tint=0xffffff,orientation?:THREE.Quaternion){
    const key=g.uuid+m.uuid+shadow;
    if(!parts.has(key))parts.set(key,{geometry:g,material:m,label,shadow,matrices:[],colors:[]});
    d.position.set(x,y,z);d.scale.set(sx,sy,sz);d.rotation.set(0,yaw,0);if(orientation)d.quaternion.copy(orientation);
    d.updateMatrix();const p=parts.get(key)!;p.matrices.push(d.matrix.clone());p.colors.push(color.setHex(tint).clone());
  }
  const box=(m:THREE.MeshStandardMaterial,x:number,y:number,z:number,w:number,h:number,b:number,yaw=0,tint=0xffffff,shadow=true)=>
    part(block,m,m.name,shadow,x,y,z,w,h,b,yaw,tint);
  const col=(m:THREE.MeshStandardMaterial,x:number,y:number,z:number,w:number,h:number,yaw=0,shadow=true)=>
    part(cylinder,m,m.name,shadow,x,y,z,w,h,w,yaw);
  const rod=(m:THREE.MeshStandardMaterial,a:THREE.Vector3,b:THREE.Vector3,w:number,shadow=true)=>{
    const axis=b.clone().sub(a),center=a.clone().add(b).multiplyScalar(.5);
    part(branch,m,'Tapered limbs',shadow,center.x,center.y,center.z,w,axis.length(),w,0,0xffffff,new THREE.Quaternion().setFromUnitVectors(up,axis.normalize()));
  };
  function frame(centerX:number,centerZ:number,theta:number){
    return (m:THREE.MeshStandardMaterial,x:number,y:number,z:number,w:number,h:number,b:number,tint=0xffffff,shadow=true)=>{
      const c=Math.cos(theta),s=Math.sin(theta);
      box(m,centerX+c*x+s*z,y,centerZ-s*x+c*z,w,h,b,theta,tint,shadow);
    };
  }
  // Near lamps arranged away from the three southern portal approaches.
  for(const angle of [0,1.0,Math.PI/2,2.14,Math.PI]){
    const r=ringRadius+1.65,x=Math.cos(angle)*r,z=Math.sin(angle)*r,turn=-angle+Math.PI/2;
    const b=frame(x,z,turn);
    b(trim,0,.13,0,.72,.26,.72);b(stone,0,.38,0,.47,.22,.47);
    col(mountain?stone:roof,x,.77,z,.34,.7);
    b(stone,0,1.13,0,.56,.18,.56);b(glass,0,1.39,0,.31,.34,.31);
    for(const a of [-1,1])for(const c of [-1,1]) b(accent,a*.205,1.39,c*.205,.052,.44,.052);
    b(roof,0,1.67,0,.62,.18,.62);b(roof,0,1.82,0,.40,.12,.40);
    b(accent,0,1.92,0,.15,.11,.15);
  }
  // Stone border around the playable surface, no raised collision obstacle.
  for(let i=0;i<40;i++){
    const a=i*TAU/40,r=ringRadius+.25;
    box(trim,r*Math.sin(a),.006,r*Math.cos(a),.73,.022,.27,a,0xffffff,false);
  }
  if(mountain){
    // Monumental timber torii and curved, segmented cap. Kept behind portals.
    const gate=frame(0,-12.5,0);
    for(const side of [-1,1]){
      gate(stone,side*3, .22,0,1.35,.44,1.35);
      gate(trim,side*3,.53,0,1.04,.21,1.04);
      gate(lacquer,side*3,2.74,0,.72,4.3,.72);
      gate(accent,side*3,1.12,0,.79,.15,.79);
      gate(roof,side*3,4.86,0,.89,.23,.88);
    }
    gate(lacquer,0,4.05,0,7.15,.31,.43);
    gate(lacquer,0,4.95,0,8.2,.44,.67);
    for(let i=-6;i<=6;i++){
      const y=5.26+.24*(Math.abs(i)/6)**2;
      gate(roof,i*.68,y,0,.72,.23,1.06);
      gate(accent,i*.68,y+.12,.53,.68,.065,.05);
    }
    gate(plaster,0,4.51,.31,.58,.52,.09);
    // Two timber pavilions, layered eaves and lattice windows.
    for(const side of [-1,1]){
      const house=frame(side*10.5,-13.8,side*-.25);
      house(trim,0,.20,0,5.1,.4,4.4);house(stone,0,.5,0,4.6,.22,3.9);
      house(plaster,0,1.80,0,3.9,2.4,3.1);
      for(const x of [-1.96,-.65,.65,1.96])house(wood,x,1.86,1.58,.18,2.58,.18);
      for(const x of [-1.28,0,1.28]){house(wood,x,1.79,1.67,1.02,1.7,.08);for(const dx of [-.31,0,.31])house(plaster,x+dx,1.79,1.73,.11,1.48,.05);}
      part(hip,roof,'Curving ceramic hip roof',true,side*10.5,3.05,-13.8,5.45,1.52,4.62,side*-.25);
      for(const sign of [-1,1])house(wood,0,3.04,sign*2.17,5.35,.14,.18);
      house(roof,0,4.59,0,2.02,.19,.25);
      for(let i=0;i<9;i++)house(accent,(i-4)*.60,3.14,2.28,.065,.09,.17);

    }
    // Bouldery steps and bumpy path beneath gate, not inside combat circle.
    for(let i=0;i<5;i++)gate(stone,0,.07+i*.018,3.45-i*.58,3.2,.16,.55);
    // Sakura grove: irregular branch geometry and layered dusty pink foliage.
    for(let i=0;i<12;i++){
      const a=i*TAU/12+.19,r=12.9+random()*2.1;
      const x=Math.cos(a)*r,z=Math.sin(a)*r,h=2.55+random()*1.15;
      const root=new THREE.Vector3(x,GROUND,z),fork=new THREE.Vector3(x+(random()-.5)*.32,h*.67,z+(random()-.5)*.32);
      rod(wood,root,fork,.44,true);
      for(let j=0;j<4;j++){
        const b=j*TAU/4+random()*.4,end=new THREE.Vector3(fork.x+Math.cos(b)*(.92+random()*.55),h+random()*.55,fork.z+Math.sin(b)*1.2);
        rod(wood,fork,end,.16);
        for(let k=0;k<5;k++){
          const q=.41+random()*.48,tint=[0xe4a5ad,0xc67f91,0xf3bdbe,0xa76981][Math.floor(random()*4)];
          part(sphere,leaves,'Sakura crown',true,end.x+(random()-.5)*1.32,end.y+(random()-.5)*.8,end.z+(random()-.5)*1.32,q,.36+q*.28,q,random()*TAU,tint);
        }
      }
    }
  }else{
    // Weathered colonnade with four original masonry arch façades.
    for(let sector=0;sector<4;sector++){
      const a=sector*TAU/4+Math.PI/4,r=13.8,x=Math.cos(a)*r,z=Math.sin(a)*r;
      const theta=Math.PI/2-a,f=frame(x,z,theta);
      for(const side of [-1,1]){
        const p=side*2.55;
        f(trim,p,.18,0,1.58,.36,1.58);
        f(stone,p,.52,0,1.23,.31,1.23);
        const c=Math.cos(theta),ss=Math.sin(theta);
        part(flute,stone,'Fluted marble shafts',true,x+c*p,2.36,z-ss*p,1.02,3.27,1.02,theta);
        f(roof,p,4.03,0,1.12,.23,1.15);
        f(accent,p,4.23,0,1.18,.12,1.22);
        // Thin pilaster ribs, colored inlay and hanging lantern on each pier.
        for(const side2 of [-1,1])f(trim,p+side2*.36,2.16,.45,.10,2.6,.09);
        f(glass,p,2.94,.51,.26,.43,.10);
        f(accent,p,3.23,.53,.40,.12,.14);
      }
      // Voussoirs follow a real arch curve. Tangential segment orientation is
      // around the gate's local vertical plane, not a glowing primitive torus.
      for(let i=0;i<15;i++){
        const b=(i+.5)*Math.PI/15,rad=2.55,u=rad*Math.cos(b),y=4.25+rad*Math.sin(b);
        const centerX=x+Math.cos(theta)*u,centerZ=z-Math.sin(theta)*u;
        const rotation=new THREE.Quaternion().setFromEuler(new THREE.Euler(0,theta,0))
          .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),b-Math.PI/2));
        part(block,stone,'Vault blocks',true,centerX,y,centerZ,.56,.57,.88,0,0xffffff,rotation);
      }
      f(accent,0,7.09,0,.78,.22,1.0);
      f(roof,0,7.31,0,1.12,.19,.92);
    }
    // A central open temple loggia, real stone steps and carved entablature.
    const temple=frame(0,-14.8,0);
    for(let i=0;i<4;i++)temple(stone,0,.10+i*.10,2.2-i*.46,7.5-i*.28,.20,.50);
    temple(trim,0,.35,0,8.7,.70,3.6);
    for(const x of [-3.25,-1.72,1.72,3.25]){
      temple(stone,x,.92,.35,1.1,.44,1.1);
      part(flute,stone,'Fluted marble shafts',true,x,2.82,-14.45,.91,3.47,.91);
      temple(roof,x,4.63,.35,1.12,.20,1.12);temple(accent,x,4.79,.35,1.15,.08,1.16);
    }
    temple(stone,0,5.10,.35,8.45,.48,1.42);temple(roof,0,5.46,.35,8.85,.22,1.58);
    for(let i=0;i<9;i++)temple(accent,(i-4)*.88,5.10,1.10,.18,.22,.08);
    part(hip,roof,'Ceremonial roof',true,0,5.57,-14.45,9.0,1.94,2.0);
    temple(accent,0,7.58,.35,2.9,.15,.30);
    // Terrace balustrades with jade rails and repeated carved balusters.
    for(let i=0;i<16;i++){
      const a=i*TAU/16+.08,r=10.6,x=Math.cos(a)*r,z=Math.sin(a)*r;
      if(z<-7.5)continue; // clear entrance and portal routes
      const f=frame(x,z,Math.PI/2-a);
      f(trim,0,.15,0,2.55,.29,.52);
      for(const t of [-.95,-.32,.32,.95])f(stone,t,.65,0,.31,.75,.33);
      f(roof,0,1.13,0,2.55,.18,.58);f(accent,0,1.25,0,2.48,.07,.55);
    }
    // Emerald cypress-like clusters on outer cliffs, lower than the sky arch.
    for(let i=0;i<10;i++){
      const a=i*TAU/10+.12,r=16+random()*3,x=Math.cos(a)*r,z=Math.sin(a)*r,h=2.1+random()*1.5;
      col(wood,x,h*.47,z,.26,h*.95,0,false);
      for(let k=0;k<3;k++)part(sphere,leaves,'Cypress crown',false,x,h*.55+k*.65,z,.65-k*.08,1.15-k*.18,.66-k*.08,a,0x46786a);
    }
  }
  // Foreground broken rocks and two distant mountain layers, all outside ring.
  for(let i=0;i<24;i++){
    const a=i*TAU/24 + (random()-.5)*.14,r=17+random()*5;
    part(ridge[i%3],rock,'Near carved cliffs',false,Math.cos(a)*r,GROUND,Math.sin(a)*r,1.3+random()*1.25,1.7+random()*3.2,1.2+random()*1.3,
      random()*TAU,mountain?0x776d77:0x547779);
  }
  for(let layer=0;layer<2;layer++)for(let i=0;i<14;i++){
    const a=(i+layer*.5)*TAU/14,r=30+layer*13+random()*5,h=5+random()*8+layer*3;
    part(massif[i%3],rock,'Distant mountain strata',false,Math.cos(a)*r,GROUND,Math.sin(a)*r,7+random()*5,h,6+random()*5,random()*TAU,
      mountain?(layer?0x827985:0x596473):(layer?0x95acb9:0x557988));
  }
  const meshes:THREE.InstancedMesh[]=[];
  for(const part of parts.values()){
    const mesh=new THREE.InstancedMesh(part.geometry,part.material,part.matrices.length);
    mesh.name=part.label;mesh.castShadow=part.shadow;mesh.receiveShadow=true;
    part.matrices.forEach((m,i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,part.colors[i]);});
    mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    mesh.computeBoundingBox();mesh.computeBoundingSphere();group.add(mesh);meshes.push(mesh);
  }
  let disposed=false;
  return {group,meshes,textures,floor,dispose(){
    if(disposed)return;disposed=true;group.removeFromParent();
    for(const m of meshes)m.dispose();for(const g of geometries)g.dispose();
    for(const m of mats)m.dispose();for(const t of textures)t.dispose();
  }};
}
