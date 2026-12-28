import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {CinematicImpactPool,impactProfile,impactSpritePixels,makeCrescentGeometry,MAX_IMPACT_SLOTS,MAX_SPARKS_PER_IMPACT,MAX_CRIMSON_DROPLETS_PER_IMPACT} from '../src/game/cinematicImpact.ts';
import {CombatParticles} from '../src/particles.ts';
import {PackVfxEngine} from '../src/packVfx.ts';

test('confirmed impacts retain distinct visual language; no effects for misses/cast-only events',()=>{
  const c=impactProfile('crit','sorcery_clash',true)!;
  expect(c.style).toBe('crimson');expect(c.color).toBe(0xff3150);
  expect(impactProfile('crit','sorcery_clash',false)!.style).toBe('arcane');
  expect(impactProfile('block','sorcery_clash',true)!.color).toBe(0x67bfff);
  expect(impactProfile('parry','hand_combat',true)!.style).toBe('parry');
  expect(impactProfile('finisher','hand_combat',false)!.sparks).toBeGreaterThan(impactProfile('hit','hand_combat',false)!.sparks);
  expect(impactProfile('finisher','hand_combat',false)!.floor).toBe(true);
  expect(impactProfile('hit','hand_combat',false)!.floor).toBe(false);
  for(const event of ['slip','special','gong'] as const)expect(impactProfile(event,'sorcery_clash',true)).toBeNull();
});

test('three distinct original impact textures have transparent edges and structured alpha',()=>{
  const arrays=['flare','wave','ground'].map(x=>impactSpritePixels(x as any,128));
  for(const a of arrays){
    expect(a.length).toBe(128*128*4);expect(a[3]).toBe(0);
    expect(a[(127*128+127)*4+3]).toBe(0);
    const alpha=a.filter((_,i)=>i%4===3);
    expect(new Set(alpha).size).toBeGreaterThan(64);
    expect(Math.max(...alpha)).toBeGreaterThan(80);
  }
  expect(arrays[0][(64*128+64)*4+3]).toBeGreaterThan(200);
  expect(arrays[1][(64*128+64)*4+3]).toBeLessThan(10);
  expect(arrays[0]).not.toEqual(arrays[1]);expect(arrays[1]).not.toEqual(arrays[2]);
  expect(()=>impactSpritePixels('flare',1024)).toThrow();
});

test('pool is bounded, immediate visible at hitstop, and expires completely',()=>{
  const vfx=new CinematicImpactPool(),a=new THREE.Vector3(0,1.3,0);
  expect(vfx.streaks.count).toBe(0);
  const children=vfx.group.children.length;
  expect(vfx.spawn('slip',a,'hand_combat',false)).toBe(false);
  expect(vfx.spawn('hit',new THREE.Vector3(NaN,1,0),'hand_combat',false)).toBe(false);
  expect(vfx.spawn('boss_surge',a,'sorcery_clash',true)).toBe(true);
  expect(vfx.streaks.count).toBe(16);expect(vfx.light.intensity).toBeGreaterThan(0);
  expect(vfx.light.castShadow).toBe(false);
  expect(vfx.group.children.filter(o=>(o as THREE.Mesh).isMesh&&o.visible).length).toBe(6);
  expect(vfx.droplets.count).toBe(10);
  for(let i=0;i<40;i++)vfx.spawn('finisher',a,'sorcery_clash',true);
  expect(vfx.group.children.length).toBe(children);
  expect(vfx.streaks.count).toBeLessThanOrEqual(MAX_IMPACT_SLOTS*MAX_SPARKS_PER_IMPACT);
  expect(vfx.droplets.count).toBeLessThanOrEqual(MAX_IMPACT_SLOTS*MAX_CRIMSON_DROPLETS_PER_IMPACT);
  const matrix=new THREE.Matrix4();
  for(let i=0;i<vfx.streaks.count;i++){
    vfx.streaks.getMatrixAt(i,matrix); expect(matrix.elements.every(Number.isFinite)).toBe(true);
  }
  vfx.update(.2,new THREE.Vector3(4,3,7));
  expect(vfx.light.intensity).toBeLessThan(10);
  vfx.update(1);expect(vfx.streaks.count).toBe(0);expect(vfx.droplets.count).toBe(0);expect(vfx.light.intensity).toBe(0);
  expect(vfx.group.children.filter(o=>(o as THREE.Mesh).isMesh&&o!==vfx.streaks&&o.visible).length).toBe(0);
  vfx.dispose();
  expect(vfx.spawn('hit',a,'hand_combat',false)).toBe(false);
});

test('world spark trajectories are independent of frame partition, and clear handles seeking',()=>{
  const a=new CinematicImpactPool(),b=new CinematicImpactPool(),v=new THREE.Vector3(.3,1.2,-.2);
  a.spawn('finisher',v,'sorcery_clash',true);b.spawn('finisher',v,'sorcery_clash',true);
  a.update(.18);for(let i=0;i<9;i++)b.update(.02);
  expect(a.streaks.count).toBe(b.streaks.count);
  const m=new THREE.Matrix4(),n=new THREE.Matrix4();
  for(let i=0;i<a.streaks.count;i++){
    a.streaks.getMatrixAt(i,m);b.streaks.getMatrixAt(i,n);
    for(let j=0;j<16;j++)expect(m.elements[j]).toBeCloseTo(n.elements[j],5);
  }
  b.clear();expect(b.streaks.count).toBe(0);expect(b.light.intensity).toBe(0);
  a.dispose();b.dispose();
});

test('energy crescent uses tapered vertex alpha, finite indexed geometry and shared texture pool',()=>{
  const g=makeCrescentGeometry();const p=g.getAttribute('position'),c=g.getAttribute('color');
  expect(p.count).toBe(164);expect(c.itemSize).toBe(4);expect(g.index!.count).toBe(720);
  expect(Array.from(p.array).every(Number.isFinite)).toBe(true);
  expect(c.getW(0)).toBe(0);expect(c.getW(c.count-1)).toBe(0);
  expect(c.getW(20*4+1)).toBeGreaterThan(.8);expect(c.getW(20*4)).toBe(0);
  g.dispose();
});

test('arcane presentation still hits once, clears callbacks and disposes sprite texture',()=>{
  const p=new PackVfxEngine(),particles=new CombatParticles();
  const start=new THREE.Vector3(0,1.24,0),target=new THREE.Vector3(0,0,-2);
  let hits=0;
  p.launchProjectile({owner:'p1',origin:start,speed:9.5,colorHex:0xc084fc,onImpact:()=>hits++});
  p.spawnSlashArc(start,0,0,0x80d8ff);
  const projectile=p.group.children.find(c=>c.isGroup&&c.visible)!;
  expect(projectile.children.some(c=>(c as THREE.Sprite).isSprite)).toBe(true);
  const sprite=projectile.children.find(c=>(c as THREE.Sprite).isSprite) as THREE.Sprite;
  let disposed=0;sprite.material.map!.addEventListener('dispose',()=>disposed++);
  for(let i=0;i<40;i++)p.update(.016,start,target,particles);
  expect(hits).toBe(1);expect(projectile.visible).toBe(false);
  p.launchProjectile({owner:'p1',origin:start,speed:9.5,colorHex:0xff3150,onImpact:()=>hits++});
  p.clear();for(let i=0;i<40;i++)p.update(.016,start,target,particles);expect(hits).toBe(1);
  p.dispose();particles.dispose();expect(disposed).toBe(1);
});

test('actual CombatParticles integration clears both legacy and cinematic pools',()=>{
  const p=new CombatParticles(),origin=new THREE.Vector3(0,1.25,0);
  const streaks=p.group.getObjectByName('Cinematic impact effects')!.children.find(o=>(o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
  const legacy=p.group.children.find(o=>(o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh;
  expect(legacy.count).toBe(0);
  p.spawnBurst(origin,0xff6600,10);p.spawnCinematicImpact('finisher',origin,'hand_combat',true);
  p.update(.05);expect(streaks.count).toBe(16);expect(legacy.count).toBe(10);
  p.clear();expect(legacy.count).toBe(0);expect(streaks.count).toBe(0);
  p.update(1);expect(streaks.count).toBe(0);expect(legacy.count).toBe(0);p.dispose();
});

import {ReplayCaptureMode} from '../src/game/replayCapture.ts';
test('clean replay capture is opt-in and first Escape restores controls',()=>{
  const mode=new ReplayCaptureMode();
  expect(mode.active).toBe(false);
  expect(mode.toggle(false)).toBe(false);
  expect(mode.toggle(true)).toBe(true);
  expect(mode.restore()).toBe(true);expect(mode.active).toBe(false);
  expect(mode.restore()).toBe(false);
  expect(mode.toggle(true)).toBe(true);
  expect(mode.toggle(true)).toBe(false);
  expect(mode.toggle(true)).toBe(true);expect(mode.toggle(false)).toBe(false);
});

test('crimson haze and droplets are exclusive to confirmed crimson events, bounded, and deterministic',()=>{
  const a=new CinematicImpactPool(),b=new CinematicImpactPool(),v=new THREE.Vector3(0,1.24,0);
  expect(impactProfile('finisher','hand_combat',true)!.style).toBe('crimson');
  expect(impactProfile('hit','hand_combat',true)!.style).toBe('crimson');
  expect(impactProfile('hit','hand_combat',false)!.style).toBe('strike');
  a.spawn('block',v,'sorcery_clash',true);expect(a.droplets.count).toBe(0);
  a.clear();a.dispose();
  const c=new CinematicImpactPool();
  c.spawn('finisher',v,'sorcery_clash',true);b.spawn('finisher',v,'sorcery_clash',true);
  const haze=c.group.children.find(o=>o.name==='Crimson haze'&&o.visible) as THREE.Mesh;
  expect(haze).toBeTruthy();expect((haze.material as THREE.MeshBasicMaterial).depthWrite).toBe(false);
  c.update(.2);for(let i=0;i<10;i++)b.update(.02);
  const m=new THREE.Matrix4(),n=new THREE.Matrix4();
  expect(c.droplets.count).toBe(b.droplets.count);
  for(let i=0;i<c.droplets.count;i++){
    c.droplets.getMatrixAt(i,m);b.droplets.getMatrixAt(i,n);
    for(let j=0;j<16;j++)expect(m.elements[j]).toBeCloseTo(n.elements[j],5);
    expect(m.elements[13]).toBeGreaterThanOrEqual(.045);
  }
  for(const type of ['crimsonFlare','crimsonWave','crimsonMist'] as const){
    const p=impactSpritePixels(type);expect(p[3]).toBe(0);expect(Math.max(...p.filter((_,i)=>i%4===3))).toBeGreaterThan(80);
  }
  c.clear();expect(c.droplets.visible).toBe(false);expect(c.droplets.count).toBe(0);expect(haze.visible).toBe(false);
  c.dispose();b.dispose();
});

import {SPELL_MOVES, spellGlyphPixels} from '../src/game/spellArt.ts';
import {MoveType} from '../src/types.ts';
test('confirmed spells have distinct actual mapped impact meshes and dark palettes without extra scene objects',()=>{
  const fx=new CinematicImpactPool(),v=new THREE.Vector3(0,1.25,0);
  const count=fx.group.children.length;
  for(const dark of [false,true]){
    const colors=new Set<number>();
    for(const move of SPELL_MOVES){
      fx.clear();
      const profile=impactProfile('hit','sorcery_clash',dark,undefined,move)!;
      colors.add(profile.color);
      expect(fx.spawn('hit',v,'sorcery_clash',dark,undefined,move)).toBe(true);
      const glyph=fx.group.children.find(o=>{
        const m=o as THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
        return m.isMesh&&m.visible&&m.material.map?.image?.width===96;
      }) as THREE.Mesh<THREE.PlaneGeometry,THREE.MeshBasicMaterial>;
      expect(glyph).toBeTruthy();
      expect((glyph.material.map as THREE.DataTexture).image.data).toEqual(spellGlyphPixels(move));
      if(move===MoveType.RIGHT_PUNCH)expect(glyph.scale.y/glyph.scale.x).toBeCloseTo(1.7);
      expect(fx.streaks.count).toBe(profile.sparks);
      expect(fx.droplets.count>0).toBe(dark);
      expect(fx.group.children.length).toBe(count);
      fx.update(profile.duration+.01);
      expect(fx.streaks.count).toBe(0);expect(glyph.visible).toBe(false);
    }
    expect(colors.size).toBe(4);
  }
  fx.dispose();
});

test('block, parry, miss and old replay compatibility do not become damage signatures',()=>{
  for(const move of SPELL_MOVES){
    for(const event of ['block','parry','slip','gong','special'] as const)
      expect(impactProfile(event,'sorcery_clash',true,undefined,move)).toEqual(impactProfile(event,'sorcery_clash',true));
    expect(impactProfile('hit','hand_combat',true,undefined,move)).toEqual(impactProfile('hit','hand_combat',true));
    expect(impactProfile('break','sorcery_clash',true,undefined,move)!.color).toBe(0xff963e);
  }
  expect(impactProfile('hit','sorcery_clash',true,undefined,'not-a-spell')).toEqual(impactProfile('hit','sorcery_clash',true));
  const fx=new CinematicImpactPool(),origin=new THREE.Vector3(0,1,0);
  for(let i=0;i<40;i++)fx.spawn('hit',origin,'sorcery_clash',true,undefined,SPELL_MOVES[i%4]);
  expect(fx.streaks.count).toBeLessThanOrEqual(MAX_IMPACT_SLOTS*MAX_SPARKS_PER_IMPACT);
  expect(fx.droplets.count).toBeLessThanOrEqual(MAX_IMPACT_SLOTS*MAX_CRIMSON_DROPLETS_PER_IMPACT);
  fx.clear();expect(fx.light.intensity).toBe(0);fx.dispose();
});
