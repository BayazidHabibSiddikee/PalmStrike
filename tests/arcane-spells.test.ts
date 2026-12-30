import {expect,test} from 'bun:test';
import * as THREE from 'three';
import {MoveType} from '../src/types.ts';
import {SPELL_MOVES,SPELL_APPEARANCE,usesSpellProjectile,spellColor,spellGlyphPixels,parseServerSpells,interpolateReplaySpells,MAX_SERVER_SPELLS} from '../src/game/spellArt.ts';
import {PackVfxEngine} from '../src/packVfx.ts';
import {CombatParticles} from '../src/particles.ts';

const workerText=await Bun.file(new URL('../cloudflare/worker.js',import.meta.url)).text();
const W=new Function(workerText.slice(workerText.indexOf('const CODE_CHARS'),workerText.indexOf('export class RoomHub'))+
  ';return {makeRoom,makeFighter,stepRoom,castRoomSpell,advanceRoomSpells,serializeRoom,restoreRoom,PACK_TUNING,spendFighterChi,gainFighterChi,requestFighterChi,advancePendingChi};')();
const serverText=await Bun.file(new URL('../server.ts',import.meta.url)).text();
const serverJs=new Bun.Transpiler({loader:'ts'}).transformSync(serverText.slice(serverText.indexOf('interface PackTuning'),serverText.indexOf('async function main(')));
const S=new Function(serverJs+';return {stepRoom,castRoomSpell,advanceRoomSpells,PACK_TUNING,spendFighterChi,gainFighterChi,requestFighterChi,advancePendingChi};')();
function room(mode='1v1'){
  const r=W.makeRoom('MAGIC1',mode,'sorcery_clash','a');
  const a=W.makeFighter({id:'a',name:'A',styleId:'boxing'},mode==='royale'?'ffa':'red');
  const b=W.makeFighter({id:'b',name:'B',styleId:'boxing'},mode==='royale'?'ffa':'blue');
  a.z=-1;a.yaw=0;b.z=1;b.yaw=Math.PI;r.fighters.set(a.id,a);r.fighters.set(b.id,b);r.phase='fighting';
  return {r,a,b};
}
function fire(r:any,a:any,move:string,impl=W){a.move=move;impl.castRoomSpell(r,a,impl.PACK_TUNING.sorcery_clash);}
function advance(r:any,seconds:number,impl=W){for(let i=0;i<seconds*20;i++)impl.advanceRoomSpells(r,.05,impl.PACK_TUNING.sorcery_clash);}

test('four real server spell casts have travel time and authoritative damage in both implementations',()=>{
  for(const move of SPELL_MOVES){
    const w=room(),s=room();
    fire(w.r,w.a,move);fire(s.r,s.a,move,S);
    expect(w.r.spells).toHaveLength(1);expect(w.r.spells[0].move).toBe(move);
    advance(w.r,.05);advance(s.r,.05,S);
    expect(w.b.hp).toBe(100);expect(w.r.spells).toHaveLength(1); // a visible frame, not instant melee
    advance(w.r,.5);advance(s.r,.5,S);
    expect(w.b.hp).toBeLessThan(100);expect(w.r.spells).toEqual([]);
    expect(s.b.hp).toBe(w.b.hp);expect(s.r.events).toEqual(w.r.events);
    expect(w.r.events.filter((e:any)=>e.kind==='hit')).toHaveLength(1);
    expect(w.r.events[0].spell).toBe(move);
    expect(W.restoreRoom(W.serializeRoom(w.r)).events[0].spell).toBe(move);
  }
});

test('projectile hit uses captured spell, guards/parry/dodges at arrival, never hits teammate',()=>{
  for(const impl of [W,S]){
    const {r,a,b}=room('4v4');
    const ally=W.makeFighter({id:'ally',name:'Ally',styleId:'boxing'},'red');ally.z=-.1;r.fighters.set(ally.id,ally);
    fire(r,a,'heavy_strike',impl);a.move='left_punch';b.blocking=true;b.strongGuard=false;
    advance(r,.6,impl);
    expect(b.hp).toBeLessThan(85);expect(r.events[0].kind).toBe('break');expect(r.events[0].spell).toBe('heavy_strike');expect(ally.hp).toBe(100);
    const d=room();fire(d.r,d.a,'right_punch',impl);d.b.dodgeTimer=1;advance(d.r,.6,impl);
    expect(d.b.hp).toBe(100);expect(d.r.events[0].kind).toBe('slip');expect(d.r.events[0].spell).toBe('right_punch');
    const p=room();fire(p.r,p.a,'left_punch',impl);p.b.blocking=true;p.b.parryTimer=1;advance(p.r,.6,impl);
    expect(p.b.hp).toBe(100);expect(p.r.events[0].kind).toBe('parry');expect(p.r.events[0].spell).toBe('left_punch');expect(p.a.hitstunTimer).toBeGreaterThan(0);
  }
});

test('range, bounded Nova targets, expiry, death and countdown cleanup are enforced',()=>{
  for(const impl of [W,S]){
    const {r,a,b}=room('4v4');b.z=5;fire(r,a,'left_punch',impl);expect(r.spells).toEqual([]);
    b.z=.8;
    for(let i=0;i<6;i++){const f=W.makeFighter({id:'t'+i,name:'T',styleId:'boxing'},'blue');f.x=i*.15;f.z=1;r.fighters.set(f.id,f);}
    fire(r,a,'special',impl);expect(r.spells.length).toBe(3);
    for(let i=0;i<20;i++)fire(r,a,'special',impl);expect(r.spells.length).toBe(MAX_SERVER_SPELLS);
    r.roundCountdown=3;advance(r,.05,impl);expect(r.spells.length).toBe(0);
    const q=room();fire(q.r,q.a,'left_punch',impl);q.b.deaths++;advance(q.r,.05,impl);expect(q.r.spells.length).toBe(0);
    const x=room();fire(x.r,x.a,'left_punch',impl);x.r.fighters.delete(x.a.id);advance(x.r,.05,impl);expect(x.r.spells.length).toBe(0);
    const y=room();fire(y.r,y.a,'left_punch',impl);y.r.spells[0].age=1.34;advance(y.r,.05,impl);
    expect(y.r.spells.length).toBe(0);expect(y.b.hp).toBe(100);
  }
  const x=room();fire(x.r,x.a,'left_punch');
  const saved=W.serializeRoom(x.r);expect(W.restoreRoom(saved).spells).toEqual(x.r.spells);
  delete saved.spells;delete saved.nextSpellId;expect(W.restoreRoom(saved).spells).toEqual([]);
});

test('actual simulation tick transitions from cast to flight to impact with no extra client event',()=>{
  for(const impl of [W,S]){
    const {r,a,b}=room();a.move='left_punch';a.moveDur=.34;a.moveTimer=.1;
    impl.stepRoom(r,.05);expect(r.spells.length).toBe(1);expect(b.hp).toBe(100);
    for(let i=0;i<12;i++)impl.stepRoom(r,.05);
    expect(b.hp).toBe(91);expect(r.spells.length).toBe(0);
  }
});

test('four distinct original magical glyphs and palettes are bounded and readable',()=>{
  const images=SPELL_MOVES.map(move=>spellGlyphPixels(move));
  expect(new Set(images.map(p=>Buffer.from(p).toString('base64'))).size).toBe(4);
  expect(new Set(SPELL_MOVES.map(move=>spellColor(move,false))).size).toBe(4);
  expect(SPELL_APPEARANCE[MoveType.RIGHT_PUNCH].core[2]).toBeGreaterThan(3);
  for(const pixels of images){expect(pixels.length).toBe(96*96*4);expect(pixels[3]).toBe(0);expect(Math.max(...pixels.filter((_,i)=>i%4===3))).toBeGreaterThan(150);}
  expect(()=>spellGlyphPixels(MoveType.LEFT_PUNCH,1024)).toThrow();
});

test('spell cosmetics never change original solo travel or damage callback frame',()=>{
  const run=(move?:typeof SPELL_MOVES[number])=>{
    const fx=new PackVfxEngine(),p=new CombatParticles(),start=new THREE.Vector3(0,1.24,0),target=new THREE.Vector3(0,0,3);
    let frame=0;const hits:number[]=[];
    fx.launchProjectile({owner:'p1',origin:start,speed:11,colorHex:0xff7132,spell:move,onImpact:()=>hits.push(frame)});
    for(frame=0;frame<140;frame++)fx.update(.01,start,target,p);
    fx.dispose();p.dispose();return hits;
  };
  const baseline=run();expect(baseline).toHaveLength(1);
  for(const move of SPELL_MOVES)expect(run(move)).toEqual(baseline);
});

test('server spell visual pool is bounded and clears, malformed snapshots cannot spawn extra effects',()=>{
  const fx=new PackVfxEngine();
  const vals=Array.from({length:100},(_,i)=>({id:i+1,move:MoveType.RIGHT_PUNCH,ownerId:'a',targetId:'b',x:0,z:1}));
  const parsed=parseServerSpells(vals);expect(parsed.length).toBe(MAX_SERVER_SPELLS);
  expect(parseServerSpells([{...vals[0],x:NaN},{...vals[0],move:'unknown'},vals[1],vals[1]])).toEqual([vals[1]]);
  fx.syncServerSpells(parsed,[{id:'b',x:0,z:2}],.016,false);
  const real=fx.group.children.filter(o=>o.isGroup&&o.visible);
  expect(real.length).toBe(MAX_SERVER_SPELLS);
  const size=fx.group.children.length;
  fx.syncServerSpells([],[],.016,false);expect(fx.group.children.filter(o=>o.isGroup&&o.visible).length).toBe(0);
  fx.syncServerSpells(parsed,[{id:'b',x:0,z:2}],.016,false);expect(fx.group.children.length).toBe(size);
  fx.beginCastFrame();for(let i=0;i<20;i++)fx.showCastSigil(MoveType.SPECIAL,new THREE.Vector3(0,1,0),.2,true);
  expect(fx.group.children.filter(o=>o.name==='Casting sigil'&&o.visible).length).toBe(8);
  fx.clear();expect(fx.group.children.filter(o=>o.visible).length).toBe(0);fx.dispose();
});

test('replay samples exact recorded spell positions, with no spurious cross-round flight or damage',()=>{
  const fx=new PackVfxEngine(),p=new CombatParticles(),src=new THREE.Vector3(0,1.2,0),target=new THREE.Vector3(0,0,3);
  let hits=0;
  fx.launchProjectile({owner:'p1',origin:src,speed:11,spell:MoveType.LEFT_PUNCH,colorHex:0xff7132,onImpact:()=>hits++});
  fx.update(.05,src,target,p);const a=fx.captureSpellFrames()!;
  fx.update(.05,src,target,p);const b=fx.captureSpellFrames()!;
  const mid=interpolateReplaySpells(a,b,.5,true)!;
  expect(mid[0].z).toBeCloseTo((a[0].z+b[0].z)/2);
  expect(interpolateReplaySpells(a,b,.25,false)).toEqual(a);
  fx.clear();fx.syncReplaySpells(mid,src,target);
  const g=fx.group.children.find(o=>o.isGroup&&o.visible)!;
  expect(g.position.z).toBeCloseTo(mid[0].z);expect(g.position.y).toBeCloseTo(mid[0].y);
  for(let i=0;i<100;i++)fx.update(.02,src,target,p);
  expect(hits).toBe(0);fx.syncReplaySpells(undefined,src,target);expect(g.visible).toBe(false);fx.dispose();p.dispose();
});

import {ReplayRecorder} from '../src/replay.ts';
import {ArenaId,FighterStyleId} from '../src/types.ts';
import {impactProfile} from '../src/game/cinematicImpact.ts';
test('local replay recorder preserves confirmed spell identity through JSON storage and art selection',()=>{
  const record=new ReplayRecorder();
  record.start({arenaId:ArenaId.DARK_ARENA,mode:'solo',difficulty:'normal',styleId:FighterStyleId.BOXING,
    gamePack:'sorcery_clash',playerName:'A',playerGi:0,playerWrap:0,opponentName:'B'});
  const fighter={x:0,z:0,yaw:0,hp:100,maxHp:100,chi:0,guard:0,anim:'idle' as const,animP:0,speed:0,rounds:0};
  const frame={round:1,roundTimer:60,banner:'',combo:0,enemyCombo:0,camZoom:0,shake:0,p1:fighter,p2:fighter};
  for(let i=0;i<12;i++){
    if(i<4)record.pushEvent({kind:'hit',x:0,y:1.32,z:0,text:'-9',spell:SPELL_MOVES[i]});
    record.recordStep(.05,frame,true);
  }
  const saved=record.finalize({victory:true,playerRounds:2,enemyRounds:0,score:0,hitsLanded:4,hitsBlocked:0,finalP1HpPct:1})!;
  const reloaded=JSON.parse(JSON.stringify(saved));
  const events=reloaded.keyframes.flatMap((f:any)=>f.events??[]);
  expect(events.map((e:any)=>e.spell)).toEqual(SPELL_MOVES);
  expect(new Set(events.map((e:any)=>impactProfile(e.kind,'sorcery_clash',true,e.color,e.spell)?.color)).size).toBe(4);
  const old={...events[0]};delete old.spell;
  expect(impactProfile(old.kind,'sorcery_clash',true,old.color,old.spell)).toEqual(impactProfile('hit','sorcery_clash',true));
});

test('full-Chi magic is available in all packs but ordinary strikes stay melee outside sorcery',()=>{
  for(const move of SPELL_MOVES){
    expect(usesSpellProjectile(move,true)).toBeTrue();
    expect(usesSpellProjectile(move,false)).toBe(move===MoveType.SPECIAL);
  }
  expect(usesSpellProjectile(MoveType.NONE,true)).toBeFalse();
  for(const pack of ['hand_combat','sword_duel','wrestling_brawl','sorcery_clash']){
    for(const impl of [W,S]){
      const {r,a,b}=room();
      r.gamePack=pack;a.move='special';a.moveDur=.72;a.moveTimer=.25;
      impl.stepRoom(r,.05);expect(r.spells.length).toBe(1);expect(b.hp).toBe(100);
      expect(W.restoreRoom(W.serializeRoom(r)).spells.length).toBe(1);
      for(let i=0;i<16;i++)impl.stepRoom(r,.05);
      expect(b.hp).toBeLessThan(100);
      expect(r.events.filter((e:any)=>e.kind==='hit'&&e.spell==='special')).toHaveLength(1);
      expect(r.spells.length).toBe(0);
    }
  }
});
test('twin Chi orbs launch at separate hand origins, remain large, and impact once even if right arrives first',()=>{
  const fx=new PackVfxEngine(),particles=new CombatParticles();
  const left=new THREE.Vector3(-.4,1.24,0),right=new THREE.Vector3(.4,1.24,.5),target=new THREE.Vector3(0,0,3);
  const hits:THREE.Vector3[]=[];
  fx.launchTwinChi('p1',left,right,false,p=>hits.push(p.clone()));
  const frames=fx.captureSpellFrames()!;
  expect(frames).toHaveLength(2);
  expect(frames.map(f=>[f.x,f.y,f.z])).toEqual([left.toArray(),right.toArray()]);
  expect(frames.every(f=>f.move===MoveType.SPECIAL&&f.scale>2)).toBeTrue();
  expect(fx.group.children.filter(x=>x.name==='Chi projectile'&&x.visible)).toHaveLength(2);
  for(let i=0;i<25;i++)fx.update(.016,left,target,particles);
  expect(hits).toHaveLength(1);
  for(let i=0;i<90;i++)fx.update(.016,left,target,particles);
  expect(hits).toHaveLength(1);expect(fx.captureSpellFrames()).toBeUndefined();
  fx.dispose();particles.dispose();
});
test('one authoritative full-Chi projectile renders two cosmetic orbs, then clears both',()=>{
  const fx=new PackVfxEngine();
  const vals=[{id:1,move:MoveType.SPECIAL,ownerId:'a',targetId:'b',x:0,z:1}];
  fx.syncServerSpells(vals,[{id:'b',x:0,z:3}],.016,false);
  const orbs=fx.group.children.filter(o=>o.name==='Chi projectile'&&o.visible);
  expect(orbs).toHaveLength(2);
  expect(orbs[0].position.distanceTo(orbs[1].position)).toBeGreaterThan(.5);
  fx.syncServerSpells([],[],.016,false);
  expect(orbs.every(o=>!o.visible)).toBeTrue();
  fx.dispose();
});

test('short-range launch survives its first draw and an out-of-range cast stops at the visual destination',()=>{
  const fx=new PackVfxEngine(),particles=new CombatParticles(),left=new THREE.Vector3(-.2,1.24,0),right=new THREE.Vector3(.2,1.24,0);
  const miss=new THREE.Vector3(0,1.24,2),opponent=new THREE.Vector3(0,0,5);
  let callbacks=0;
  fx.launchTwinChi('p1',left,right,false,()=>callbacks++,miss);
  fx.update(.1,left,opponent,particles);
  expect(fx.captureSpellFrames()).toHaveLength(2);
  expect(fx.captureSpellFrames()!.map(f=>f.z)).toEqual([0,0]);
  for(let i=0;i<30;i++)fx.update(.05,left,opponent,particles);
  expect(callbacks).toBe(1);
  expect(fx.captureSpellFrames()).toBeUndefined();
  fx.dispose();particles.dispose();
});

test('both room implementations spend two reserves and capture 30/15 damage independently through flight and storage',()=>{
 for(const impl of [W,S]){
  const {r,a,b}=room();
  a.chi=100;
  expect(impl.spendFighterChi(a)).toBeTrue();expect(a.chi).toBe(50);expect(a.chiReserve).toBeTrue();
  impl.gainFighterChi(a,200);expect(a.chi).toBe(50);
  fire(r,a,'special',impl);
  expect(r.spells[0].damage).toBe(30);
  // Spend the second before the first projectile lands; each retains damage.
  expect(impl.spendFighterChi(a)).toBeTrue();expect(a.chi).toBe(0);
  fire(r,a,'special',impl);
  expect(r.spells.map((s:any)=>s.damage)).toEqual([30,15]);
  expect(W.restoreRoom(W.serializeRoom(r)).spells.map((s:any)=>s.damage)).toEqual([30,15]);
  expect(impl.spendFighterChi(a)).toBeFalse();
  advance(r,.6,impl);
  expect(b.hp).toBe(55);
  expect(r.events.filter((e:any)=>e.kind==='hit').map((e:any)=>e.text)).toEqual(['-30','-15']);
  impl.gainFighterChi(a,100);expect(impl.spendFighterChi(a)).toBeTrue();expect(a.spellDamage).toBe(30);
 }
});

test('charged magic survives busy animation and breaks both guards for exactly 30 then 15 in a normal duel',()=>{
 for(const impl of [W,S]){
  const {r,a,b}=room();r.gamePack='hand_combat';a.chi=100;a.move='left_punch';a.hitstunTimer=.2;
  a.z=-1.8;b.z=1.8;
  expect(impl.requestFighterChi(r,a,1000)).toBeTrue();
  expect(a.chi).toBe(100);expect(r.spells).toHaveLength(0);
  expect(impl.requestFighterChi(r,a,1200)).toBeTrue();expect(a.pendingChiUntil).toBe(2000);
  a.move='none';a.hitstunTimer=0;
  impl.advancePendingChi(r,a,1400);
  expect(a.chi).toBe(50);expect(a.chiReserve).toBeTrue();expect(a.hitDone).toBeTrue();expect(r.spells).toHaveLength(1);
  expect(r.spells[0].damage).toBe(30);
  // A counterattack can interrupt the animation but not erase the released orb.
  a.move='none';a.hitstunTimer=.5;b.strongGuard=true;b.blocking=true;b.guard=99;
  for(let i=0;i<15;i++)impl.advanceRoomSpells(r,.05,impl.PACK_TUNING.hand_combat);
  expect(b.hp).toBe(70);expect(b.guard).toBe(0);expect(b.strongGuard).toBeFalse();
  expect(r.events.filter((e:any)=>e.spell==='special').map((e:any)=>e.text)).toEqual(['-30']);
  a.hitstunTimer=0;b.blocking=true;b.strongGuard=true;
  expect(impl.requestFighterChi(r,a,2200)).toBeTrue();expect(a.chi).toBe(0);expect(r.spells[0].damage).toBe(15);
  for(let i=0;i<15;i++)impl.advanceRoomSpells(r,.05,impl.PACK_TUNING.hand_combat);
  expect(b.hp).toBe(55);expect(r.events.filter((e:any)=>e.spell==='special').map((e:any)=>e.text)).toEqual(['-30','-15']);
  expect(impl.requestFighterChi(r,a,3500)).toBeFalse();
 }
});
test('expired or round-invalid buffered Chi gesture cannot consume charge or launch',()=>{
 for(const impl of [W,S]){
  const {r,a}=room();a.chi=100;a.hitstunTimer=.5;
  expect(impl.requestFighterChi(r,a,1000)).toBeTrue();a.hitstunTimer=0;
  impl.advancePendingChi(r,a,2000);expect(a.chi).toBe(100);expect(r.spells).toHaveLength(0);
  a.hitstunTimer=.4;expect(impl.requestFighterChi(r,a,3000)).toBeTrue();
  r.roundCountdown=2;impl.advancePendingChi(r,a,3200);expect(a.pendingChiUntil).toBe(0);expect(a.chi).toBe(100);
  expect(impl.requestFighterChi(r,a,3200)).toBeFalse();
 }
});
test('slow-render twin Chi travel uses bounded active combat clock and still resolves once',()=>{
 const fx=new PackVfxEngine(),particles=new CombatParticles(),l=new THREE.Vector3(-.3,1.24,0),r=new THREE.Vector3(.3,1.24,0),target=new THREE.Vector3(0,0,4);
 let hits=0;fx.launchTwinChi('p1',l,r,false,()=>hits++);
 fx.update(.05,l,target,particles,.17);expect(fx.captureSpellFrames()).toHaveLength(2);
 for(let i=0;i<7;i++)fx.update(.05,l,target,particles,.17);
 expect(hits).toBe(1);fx.dispose();particles.dispose();
});
