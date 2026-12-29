import {test,expect} from 'bun:test';
import * as THREE from 'three';
import {FightCamera, type FighterCameraPoint} from '../src/game/fightCamera.ts';
import {ARENAS, FIGHT_ARENAS} from '../src/constants.ts';

const calm = {zoom:0,shake:0,reduced:false,smooth:false};
function cam(aspect=16/9) {
  return new THREE.PerspectiveCamera(50,aspect,.1,100);
}
function visible(camera: THREE.PerspectiveCamera, points: readonly FighterCameraPoint[]) {
  for(const p of points) for(const dx of [-.72,.72]) for(const dz of [-.72,.72]) for(const y of [0,2.45]) {
    const v=new THREE.Vector3(p.x+dx,y,p.z+dz).project(camera);
    expect(Math.abs(v.x)).toBeLessThan(.96);
    expect(Math.abs(v.y)).toBeLessThan(.96);
    expect(v.z).toBeGreaterThan(-1);
    expect(v.z).toBeLessThan(1);
  }
}

test('all five maps fit moving, separated and crossing fighters at phone, tablet and desktop aspect ratios',()=>{
  for(const id of FIGHT_ARENAS) for(const aspect of [9/20,9/16,3/4,1,16/9,21/9]){
    const radius=ARENAS[id].ringRadius-.55;
    const camera=cam(aspect),rig=new FightCamera();
    for(let i=0;i<=180;i++){
      const t=i/180,angle=t*2*Math.PI,span=Math.abs(Math.sin(t*3*Math.PI))*radius;
      const x=Math.cos(angle)*span,z=Math.sin(angle)*span;
      const points=[{x,z},{x:-x,z:-z}];
      rig.frame(camera,points,1/60,90,{...calm,zoom:8,shake:.45});
      visible(camera,points);
      expect(camera.position.y).toBeGreaterThan(1.2);
      // Never orbit behind the two players and invert the screen's orientation.
      expect(camera.position.z).toBeGreaterThan(0);
    }
  }
});

test('common-side edge movement, full 4v4 spread, live rotate and KO shrink keep silhouettes inside frame',()=>{
  for(const aspect of [9/20,16/9]){
    const camera=cam(aspect),rig=new FightCamera();
    const fighters=Array.from({length:8},(_,i)=>({x:4.5*Math.sin(i*Math.PI/4),z:4.5*Math.cos(i*Math.PI/4)}));
    for(let i=0;i<90;i++){
      const points=i<30?fighters:i<60?fighters.slice(0,3):[{x:4.4,z:.2},{x:3.9,z:.6}];
      if(i===40){camera.aspect=9/20;camera.updateProjectionMatrix();}
      rig.frame(camera,points,1/60,50,{...calm,shake:.4});
      visible(camera,points);
    }
    const distBefore = camera.position.length();
    for(let i=0;i<120;i++)rig.frame(camera,[{x:0,z:0},{x:0,z:.5}],1/60,50,calm);
    expect(camera.position.length()).toBeLessThan(distBefore);
  }
});

test('fighter identity order and screen-side crossing do not cause a 180-degree camera flip',()=>{
  const p=[{x:-2,z:-1},{x:2,z:1}];
  const a=cam(),b=cam(),ra=new FightCamera(),rb=new FightCamera();
  for(let i=0;i<60;i++){ra.frame(a,p,1/60,50,calm);rb.frame(b,[p[1],p[0]],1/60,50,calm);}
  expect(a.position.distanceTo(b.position)).toBeLessThan(1e-9);
  expect(a.quaternion.angleTo(b.quaternion)).toBeLessThan(1e-6);
});

test('damped tracking converges without frame-rate dependent drift',()=>{
  function run(fps:number){
    const camera=cam(),rig=new FightCamera();
    rig.frame(camera,[{x:0,z:0},{x:0,z:1}],1/fps,50,calm);
    for(let i=0;i<fps*3;i++)rig.frame(camera,[{x:1,z:1},{x:3,z:0}],1/fps,50,calm);
    return camera;
  }
  expect(run(30).position.distanceTo(run(120).position)).toBeLessThan(.02);
});

test('impact shake is bounded, does not accumulate, and reduced motion disables it and lens punch',()=>{
  const calmCam=cam(),impact=cam(),reduced=cam(),r0=new FightCamera(),r1=new FightCamera(),r2=new FightCamera();
  const points=[{x:0,z:1.35},{x:0,z:-1.05}];
  for(let i=0;i<180;i++){
    r0.frame(calmCam,points,1/60,50,{...calm,reduced:true});
    r1.frame(impact,points,1/60,50,{...calm,reduced:true,shake:10,zoom:10});
    r2.frame(reduced,points,1/60,50,{...calm,shake:10,zoom:0});
    expect(calmCam.position.distanceTo(impact.position)).toBe(0);
    expect(calmCam.fov).toBe(impact.fov);
    visible(reduced,points);
  }
  // On a fixed replay shot, removing effects returns exactly to the base pose.
  const a=cam(),b=cam(),ra=new FightCamera(),rb=new FightCamera();
  const position=new THREE.Vector3(2,2,5),aim=new THREE.Vector3(0,1,0);
  for(let i=0;i<180;i++){
    ra.shot(a,position,aim,1/60,50,calm,'replay');
    rb.shot(b,position,aim,1/60,50,{...calm,shake:.8},'replay');
    expect(a.position.distanceTo(b.position)).toBeLessThan(.18);
  }
  rb.shot(b,position,aim,1/60,50,calm,'replay');
  expect(a.position.distanceTo(b.position)).toBeLessThan(1e-10);
});

test('seeking and changing maps reset the camera history instead of flying through old positions',()=>{
  const camera=cam(),rig=new FightCamera();
  rig.frame(camera,[{x:4,z:4},{x:3,z:3}],1/60,50,calm);
  rig.reset();
  const points=[{x:-4,z:0},{x:-3,z:0}];
  rig.frame(camera,points,1/60,50,calm);
  visible(camera,points);
  const clean=cam();
  new FightCamera().frame(clean,points,1/60,50,calm);
  expect(clean.position.distanceTo(camera.position)).toBeLessThan(1e-10);
});

test('empty spectator snapshot and corrupt positions keep camera finite',()=>{
  const camera=cam(),rig=new FightCamera();
  for(const points of [[],[{x:NaN,z:Infinity}],[{x:0,z:0},{x:Infinity,z:1}]]){
    rig.frame(camera,points,1/60,50,calm);
    expect(camera.position.toArray().every(Number.isFinite)).toBe(true);
    expect(camera.quaternion.toArray().every(Number.isFinite)).toBe(true);
  }
});

import {GamePhase} from '../src/types.ts';
test('actual game camera update frames smoothed multiplayer rigs, then updates the finish using that pose',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const start=source.indexOf('  private updateCamera('),end=source.indexOf('  private launchVictoryFirework(',start);
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class CameraFixture { '+source.slice(start,end)+' }');
  const camera=cam(9/20);
  const xb={core:{camera,renderer:null}};
  const Fixture=new Function('THREE','GamePhase','xb','document',js+'; return CameraFixture;')(THREE,GamePhase,xb,{hidden:false});
  const points=[{id:'a',x:4,z:0,ko:false},{id:'b',x:-4,z:0,ko:false},{id:'c',x:100,z:100,ko:true}];
  const local=new THREE.Vector3(3.5,0,0),remote=new THREE.Vector3(-3.5,0,.2);
  const callOrder:string[]=[];
  let clearanceQueries=0;
  const game=Object.assign(new Fixture(),{
    fightCamera:new FightCamera(),cameraMotionPreference:{matches:false},cameraPoints:[],
    cameraFrameDt:1/60,shakeIntensity:.3,camZoomBoost:6,baseCamFov:90,baseCamNear:.1,playerRig:{setFirstPersonView:()=>{},root:{visible:true}},
    save:{graphicsProfile:'cinematic'},mode:'server_arena',phase:GamePhase.PLAYING,
    playerPos:local,enemyPos:new THREE.Vector3(1,0,1),bossCutsceneTimer:0,
    authClient:{getSnapshot:()=>({fighters:points,selfId:'a'})},
    remotePositions:new Map([['b',remote]]),remoteRigs:new Map(),
    arena:{cameraClearance:{blocked:(_:THREE.Vector3,points:readonly FighterCameraPoint[])=>{
      expect(points).toEqual([local,remote]);clearanceQueries++;return false;
    }},finish:{update:()=>{callOrder.push('finish');visible(camera,[local,remote]);}}},
    handTrails:{update:()=>{callOrder.push('trails');visible(camera,[local,remote]);}},
  });
  game.updateCamera(1/60);
  expect(callOrder).toEqual(['trails','finish']);
  expect(clearanceQueries).toBe(2);
  expect(game.cameraPoints).toEqual([local,remote]);
  expect(local.toArray()).toEqual([3.5,0,0]);
  expect(remote.toArray()).toEqual([-3.5,0,.2]);
});

import {FIGHT_VIEWPOINTS, BROADCAST_FIGHT_VIEWPOINTS, normalizeFightViewpoint, nextFightViewpoint, fightViewpointLabel} from '../src/game/fightViewpoint.ts';
import {getDefaultSave,loadSave,persistSave} from '../src/storage.ts';
import {practiceKey} from '../src/input/localPractice.ts';

test('four deliberate camera compositions fit all arenas in portrait and landscape, with smooth live transitions',()=>{
  for(const id of FIGHT_ARENAS)for(const aspect of [9/20,9/16,1,16/9,21/9]){
    const radius=ARENAS[id].ringRadius-.55;
    const camera=cam(aspect),rig=new FightCamera();
    const points=[{x:0,z:1.35},{x:0,z:-1.05}];
    const shots=new Map<string,THREE.Vector3>();
    for(const v of BROADCAST_FIGHT_VIEWPOINTS){
      const before=camera.position.clone();
      rig.frame(camera,points,1/60,90,calm,'combat',v.id);
      if(shots.size)expect(camera.position.distanceTo(before)).toBeLessThan(1.0);
      for(let i=0;i<180;i++)rig.frame(camera,points,1/60,90,calm,'combat',v.id);
      visible(camera,points);
      shots.set(v.id,camera.position.clone());
      // A close-range preset must still fit a sudden wide fight and rotation.
      for(let i=0;i<80;i++){
        const theta=i*Math.PI/40;
        const pair=[{x:radius*Math.sin(theta),z:radius*Math.cos(theta)},
          {x:-radius*Math.sin(theta),z:-radius*Math.cos(theta)}];
        rig.frame(camera,pair,1/60,90,{...calm,shake:.6,zoom:8},'combat',v.id);
        visible(camera,pair);
      }
      for(let i=0;i<180;i++)rig.frame(camera,points,1/60,90,calm,'combat',v.id);
    }
    expect(shots.get('side')!.distanceTo(shots.get('adaptive')!)).toBeGreaterThan(.5);
    expect(shots.get('wide')!.distanceTo(shots.get('adaptive')!)).toBeGreaterThan(.5);
    expect(shots.get('tactical')!.y).toBeGreaterThan(shots.get('adaptive')!.y+.5);
  }
});

test('saved viewpoint migrates safely, cycles in order, persists without changing other settings',()=>{
  expect(FIGHT_VIEWPOINTS.map(x=>x.id)).toEqual(['adaptive','side','wide','tactical','first-person']);
  for(const v of [undefined,null,'invalid',{},123])expect(normalizeFightViewpoint(v)).toBe('adaptive');
  expect(nextFightViewpoint('tactical')).toBe('first-person');
  expect(nextFightViewpoint('first-person')).toBe('adaptive');
  expect(fightViewpointLabel('first-person')).toBe('FPV');
  expect(fightViewpointLabel('tactical')).toBe('High');
  const previous=Object.getOwnPropertyDescriptor(globalThis,'window');
  let raw=JSON.stringify({wins:17,graphicsProfile:'smooth',muted:true});
  Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:{
    getItem:()=>raw,setItem:(_:string,value:string)=>{raw=value;}
  }}});
  try{
    expect(getDefaultSave().fightViewpoint).toBe('adaptive');
    const old=loadSave();
    expect(old.fightViewpoint).toBe('adaptive');
    old.fightViewpoint='tactical';
    persistSave(old);
    const reread=loadSave();
    expect(reread.fightViewpoint).toBe('tactical');
    expect(reread.wins).toBe(17);
    expect(reread.graphicsProfile).toBe('smooth');
    expect(reread.muted).toBe(true);
  }finally{if(previous)Object.defineProperty(globalThis,'window',previous);else Reflect.deleteProperty(globalThis,'window');}
});

test('actual keyboard presentation shortcut saves once, respects editing focus and leaves combat state alone',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const start=source.indexOf('  private setFightViewpoint('),end=source.indexOf('  private releaseNetworkInput',start);
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class ViewFixture { '+source.slice(start,end)+' }');
  class HTMLElementFixture { constructor(public tagName:string,public isContentEditable=false){} }
  let writes=0,resets=0,huds=0,prevented=0;
  const Fixture=new Function('GamePhase','practiceKey','normalizeFightViewpoint','nextFightViewpoint','persistSave','HTMLElement',
    js+';return ViewFixture;')(GamePhase,practiceKey,normalizeFightViewpoint,nextFightViewpoint,()=>writes++,HTMLElementFixture);
  const game=Object.assign(new Fixture(),{
    phase:GamePhase.PLAYING,mode:'server_arena',save:{fightViewpoint:'adaptive',wins:42},hp:82,
    settingsOpen:false,studioOpen:false,arena:{finish:{reset:()=>resets++}},pushHud:()=>huds++,
  });
  const key=(extra={})=>game.handleKeyDown({code:'KeyV',repeat:false,preventDefault:()=>prevented++,...extra});
  key();expect(game.save.fightViewpoint).toBe('side');
  key({repeat:true});key({target:new HTMLElementFixture('INPUT')});key({ctrlKey:true});
  game.settingsOpen=true;key();game.settingsOpen=false;
  expect(game.save.fightViewpoint).toBe('side');
  game.setFightViewpoint('wide');game.setFightViewpoint('wide');expect(game.save.fightViewpoint).toBe('wide');
  expect([writes,resets,huds,prevented]).toEqual([2,2,2,1]);
  expect(game.hp).toBe(82);expect(game.save.wins).toBe(42);
  expect(game.phase).toBe(GamePhase.PLAYING);expect(game.mode).toBe('server_arena');
});

test('Escape closes an online lobby without leaving the connected room or acting in combat',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const start=source.indexOf('  private handleKeyDown('),end=source.indexOf('  private releaseNetworkInput',start);
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class LobbyFixture { '+source.slice(start,end)+' }');
  const Fixture=new Function(js+';return LobbyFixture;')();
  let closed=0,settings=0,prevented=0;
  const game=Object.assign(new Fixture(),{
    settingsOpen:false,studioOpen:true,onlineRoomOpen:true,mode:'solo',phase:'title',
    hud:{closeOnlineLobby:()=>closed++,closeSettings:()=>settings++},
  });
  const escape=()=>game.handleKeyDown({code:'Escape',preventDefault:()=>prevented++});
  escape();expect([closed,settings,prevented]).toEqual([1,0,1]);
  game.settingsOpen=true;escape();expect([closed,settings,prevented]).toEqual([1,1,1]);
  game.settingsOpen=false;game.onlineRoomOpen=false;escape();
  expect([closed,settings,prevented]).toEqual([1,1,1]);
  expect(game.mode).toBe('solo');expect(game.phase).toBe('title');
});


test('FPV follows the eye anchor, points toward the rival, and switches back to broadcast',()=>{
  const c=cam(16/9),rig=new FightCamera();
  const head=new THREE.Vector3(0,1.65,0),rival={x:0,z:2},direction=new THREE.Vector3(0,0,1);
  rig.firstPerson(c,head,rival,direction,1/60);
  expect(c.position.distanceTo(head)).toBeLessThan(.1);
  expect(c.fov).toBe(78);
  expect(new THREE.Vector3(0,1.3,2).project(c).z).toBeGreaterThan(-1);
  expect(new THREE.Vector3(0,1.3,2).project(c).z).toBeLessThan(1);
  rig.frame(c,[{x:0,z:0},rival],1/60,60,calm,'combat','adaptive');
  expect(c.position.distanceTo(head)).toBeGreaterThan(2);
});
