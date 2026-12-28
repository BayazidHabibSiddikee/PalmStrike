import {expect,test} from 'bun:test';
import * as THREE from 'three';
import {readFileSync} from 'node:fs';
import {ArenaFirelight,fireAnchors,fireSpritePixels,INNER_FIRE_COUNT,OUTER_FIRE_COUNT,
  FLAME_PLANES_PER_FIRE,FIRE_EMBERS_PER_FIRE,FIRE_LIGHT_COUNT} from '../src/game/arenaFirelight.ts';

test('outer flame anchors match the real baked emissive lantern bowls in the courtyard GLB',()=>{
  const anchors=fireAnchors(5.2);
  expect(anchors.length).toBe(INNER_FIRE_COUNT+OUTER_FIRE_COUNT);
  for(const a of anchors.slice(0,INNER_FIRE_COUNT)){
    expect(Math.hypot(a.x,a.z)).toBeCloseTo(6.1,5);expect(a.y).toBe(1.06);
  }
  const bytes=readFileSync(new URL('../public/models/obsidian-courtyard.glb',import.meta.url));
  const len=bytes.readUInt32LE(12),j=JSON.parse(bytes.subarray(20,20+len).toString()),bin=bytes.subarray(28+len);
  const bowls=new Array(OUTER_FIRE_COUNT).fill(0);
  for(const mesh of j.meshes) for(const p of mesh.primitives){
    if(!j.materials[p.material]?.name.includes('Ember glass'))continue;
    const a=j.accessors[p.attributes.POSITION],v=j.bufferViews[a.bufferView];
    const offset=(v.byteOffset??0)+(a.byteOffset??0),stride=v.byteStride??12;
    for(let i=0;i<a.count;i++){
      const o=offset+i*stride,x=bin.readFloatLE(o),y=bin.readFloatLE(o+4),z=bin.readFloatLE(o+8);
      for(const [k,anchor] of anchors.slice(INNER_FIRE_COUNT).entries()){
        if(Math.hypot(x-anchor.x,z-anchor.z)<.35 && Math.abs(y-anchor.y)<.09) bowls[k]++;
      }
    }
  }
  for(const count of bowls)expect(count).toBeGreaterThan(8);
});

test('original fire sprites have fully transparent borders, warm structured color and a bright core',()=>{
  for(const type of ['flame','glow','pool'] as const){
    const p=fireSpritePixels(type,128);expect(p.length).toBe(128*128*4);
    for(let i=0;i<128;i++){
      for(const [x,y] of [[i,0],[i,127],[0,i],[127,i]])expect(p[(y*128+x)*4+3]).toBe(0);
    }
    const alpha=p.filter((_,i)=>i%4===3);
    expect(Math.max(...alpha)).toBeGreaterThan(70);
    expect(new Set(alpha).size).toBeGreaterThan(50);
  }
  const flame=fireSpritePixels('flame',128);
  const bottom=(Math.floor(128*.25)*128+64)*4;
  expect(flame[bottom+1]).toBeGreaterThan(150);
  expect(flame[bottom+3]).toBeGreaterThan(120);
  expect(()=>fireSpritePixels('flame',1024)).toThrow();
});

test('one bounded light system keeps inner lamps on fallback, outer flames on asset success, and exact deterministic transforms',()=>{
  const f=new ArenaFirelight(5.2),m=new THREE.Matrix4(),n=new THREE.Matrix4();
  const root=new THREE.Group();root.add(f.group);
  expect(f.pedestal.count).toBe(INNER_FIRE_COUNT);expect(f.flames.count).toBe(INNER_FIRE_COUNT*FLAME_PLANES_PER_FIRE);
  expect(f.lights.length).toBe(FIRE_LIGHT_COUNT);
  expect(f.lights.every(l=>!l.castShadow&&l.distance<=6)).toBe(true);
  const children=f.group.children.length;
  f.setOuterLoaded(true);const total=INNER_FIRE_COUNT+OUTER_FIRE_COUNT;
  expect(f.flames.count).toBe(total*FLAME_PLANES_PER_FIRE);expect(f.embers.count).toBe(total*FIRE_EMBERS_PER_FIRE);
  expect(f.pedestal.count).toBe(INNER_FIRE_COUNT);expect(f.group.children.length).toBe(children);
  f.update(.7);f.flames.getMatrixAt(0,m);
  const intensity=f.lights[0].intensity;
  f.update(9);f.update(.7);f.flames.getMatrixAt(0,n);
  expect(m.elements).toEqual(n.elements);expect(f.lights[0].intensity).toBeCloseTo(intensity,8);
  for(const batch of [f.flames,f.halos,f.pools,f.embers]){
    for(let i=0;i<batch.count;i++){batch.getMatrixAt(i,m);expect(m.elements.every(Number.isFinite)).toBe(true);}
  }
  expect(f.lights.every(l=>l.intensity>0&&l.intensity<16)).toBe(true);
  const geo=f.flames.geometry,mat=f.flames.material as THREE.MeshBasicMaterial;
  let geoDisposed=0,matDisposed=0,texDisposed=0;
  geo.addEventListener('dispose',()=>geoDisposed++);mat.addEventListener('dispose',()=>matDisposed++);
  mat.map!.addEventListener('dispose',()=>texDisposed++);
  f.dispose();f.dispose();expect([geoDisposed,matDisposed,texDisposed]).toEqual([1,1,1]);
  expect(root.children).toEqual([]);expect(f.group.children).toEqual([]);
});

test('arena only enables external lamps when the exact authored art load succeeds',async()=>{
  const s=await Bun.file(new URL('../src/arenas.ts',import.meta.url)).text();
  expect(s).toContain('firelight = new ArenaFirelight(cfg.ringRadius)');
  expect(s.indexOf('firelight?.setOuterLoaded(true)')).toBeGreaterThan(s.indexOf('importedAssets.push(asset);',s.indexOf('new ArenaFirelight')));
  expect(s).toContain('firelight?.dispose()');
  expect(s).not.toContain('new THREE.ConeGeometry(0.32, 0.85, 7)');
});
