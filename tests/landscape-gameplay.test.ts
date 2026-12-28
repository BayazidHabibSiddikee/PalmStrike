import {test,expect} from 'bun:test';
import {phoneNeedsLandscape, type OrientationState} from '../src/game/landscapeGate.ts';
import {GamePhase,MoveType} from '../src/types.ts';

const phone:OrientationState={coarse:true,touchPoints:5,screenWidth:390,screenHeight:740,width:390,height:740};
test('only compact touch phones/compact tablets require landscape; desktop portrait remains usable',()=>{
 expect(phoneNeedsLandscape(phone)).toBe(true);
 expect(phoneNeedsLandscape({...phone,width:740,height:390})).toBe(false);
 expect(phoneNeedsLandscape({...phone,width:400,height:400})).toBe(true);
 expect(phoneNeedsLandscape({...phone,coarse:false})).toBe(false);
 expect(phoneNeedsLandscape({...phone,touchPoints:0})).toBe(false);
 expect(phoneNeedsLandscape({...phone,screenWidth:1024,screenHeight:1440})).toBe(false);
 expect(phoneNeedsLandscape({...phone,width:NaN})).toBe(false);
});

test('actual game orientation sync releases controls once and uses neutral input without changing phase or round clock',async()=>{
 const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
 const start=source.indexOf('  private syncLandscape('),end=source.indexOf('  update() {',start);
 const js=new Bun.Transpiler({loader:'ts'}).transformSync('class Fixture { '+source.slice(start,end)+' }');
 let now=100,portrait=true,spectating=false,releases=0,resets=0,trailClears=0,finishResets=0;
 const calls:Array<[boolean,boolean,boolean]>=[];
 const Fixture=new Function('GamePhase','performance',js+';return Fixture;')(GamePhase,{now:()=>now});
 const game=Object.assign(new Fixture(),{
   phase:GamePhase.PLAYING,mode:'server_arena',roundTimer:41,cameraPausePhase:null,pendingCameraAction:null,orientationSuspended:false,orientationResumeUntil:0,
   landscapeGate:{sync:(active:boolean,online:boolean,preparing:boolean)=>{calls.push([active,online,preparing]);return active&&portrait;}},
   authClient:{getSnapshot:()=>({selfTeam:spectating?'spectator':'red'})},
   releaseNetworkInput:()=>releases++,cameraReadiness:{reset:()=>resets++},handTrails:{clear:()=>trailClears++},
   arena:{finish:{reset:()=>finishResets++}},
 });
 expect(game.syncLandscape()).toBe(true);
 expect(game.syncLandscape()).toBe(true);
 expect([releases,resets,trailClears,finishResets]).toEqual([1,1,1,1]);
 const action={action:MoveType.LEFT_PUNCH,pressed:true};
 const raw={moveX:1,moveZ:-1,aimYaw:2,guardHeld:true,strongGuardHeld:true,leftIntensity:1,rightIntensity:1,actions:[action],activeSources:[]};
 const neutral=game.neutraliseRotatedInput(raw);
 expect(neutral.moveX).toBe(0);expect(neutral.moveZ).toBe(0);expect(neutral.actions).toEqual([]);
 expect(neutral.guardHeld).toBe(false);expect(neutral.strongGuardHeld).toBe(false);
 expect(raw.actions).toEqual([action]);expect(game.phase).toBe(GamePhase.PLAYING);expect(game.roundTimer).toBe(41);
 portrait=false;expect(game.syncLandscape()).toBe(false);
 expect([releases,resets,trailClears,finishResets]).toEqual([2,2,2,2]);
 expect(game.neutraliseRotatedInput(raw).actions).toEqual([]);
 now+=301;expect(game.neutraliseRotatedInput(raw)).toBe(raw);
 spectating=true;portrait=true;expect(game.syncLandscape()).toBe(false);
 expect(calls.at(-1)).toEqual([false,true,false]);
});

test('actual update prelude freezes only offline play; server and peer clocks may keep running',async()=>{
 const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
 const start=source.indexOf('  update() {',source.indexOf('  private syncLandscape('));
 const end=source.indexOf('    const qualityActive',start);
 const js=new Bun.Transpiler({loader:'ts'}).transformSync('class Fixture { '+source.slice(start,end)+' return "continue"; } }');
 const Fixture=new Function('GamePhase','performance',js+';return Fixture;')(GamePhase,{now:()=>1000});
 let polls=0,clears=0;
 const game=Object.assign(new Fixture(),{phase:GamePhase.PLAYING,mode:'solo',lastFrameMs:980,
   applySelectedGraphicsProfile:()=>{},syncLandscape:()=>true,cameraPreflightIdle:()=>false,updateCameraFightBudget:()=>{},inputHub:{poll:()=>polls++},practiceInput:{clear:()=>clears++}});
 expect(game.update()).toBeUndefined();
 expect([polls,clears]).toEqual([1,1]);
 game.mode='server_arena';expect(game.update()).toBe('continue');
 game.mode='online';expect(game.update()).toBe('continue');
 expect([polls,clears]).toEqual([1,1]);
 game.phase=GamePhase.EXPLORE;expect(game.update()).toBeUndefined();
});
