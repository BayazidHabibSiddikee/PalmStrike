import { expect,test } from 'bun:test';
import { CameraReadiness, cameraReadinessMessage } from '../src/input/cameraReadiness.ts';
import { GamePhase } from '../src/types.ts';

test('readiness requires three distinct observed hand frames, permits one or two hands',()=>{
  const gate=new CameraReadiness();
  gate.observe(1,100);
  gate.observe(1,100);
  gate.observe(1,145);
  expect(gate.ready(145)).toBe(false);
  gate.observe(2,190);
  expect(gate.ready(190)).toBe(true);
  expect(gate.ready(590)).toBe(true);
  expect(gate.ready(591)).toBe(false);
  gate.observe(2,600);
  expect(gate.ready(600)).toBe(false);
});

test('loss, invalid frames, old timestamps, and camera reset drop readiness',()=>{
  const gate=new CameraReadiness();
  for(const t of [100,145,190])gate.observe(2,t);
  gate.observe(0,200);expect(gate.ready(200)).toBe(false);
  for(const t of [300,345,390])gate.observe(1,t);
  gate.observe(2,350);expect(gate.ready(350)).toBe(false);
  gate.observe(3,400); expect(gate.ready(400)).toBe(false);
  gate.observe(1,NaN); expect(gate.ready(400)).toBe(false);
  for(const t of [500,545,590])gate.observe(1,t);
  expect(gate.ready(580)).toBe(false);
  expect(gate.ready(590)).toBe(true);
  gate.reset();expect(gate.ready(590)).toBe(false);
});

test('actual game readiness gate postpones entry, clears queued gestures, and keeps training accessible',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const body=source.slice(source.indexOf('  private cameraUsable('),source.indexOf('  private cancelCamera('));
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class GateMethods {\n'+body+'\n}');
  let now=100, starts=0, actions=0, guardsCleared=0;
  const document={hidden:false}, performance={now:()=>now};
  const GateMethods=new Function('GamePhase','document','performance','STATIC_BETA',js+'; return GateMethods')(GamePhase,document,performance,false);
  const s:any=new GateMethods();
  Object.assign(s,{cameraStatus:'off',cameraReadiness:new CameraReadiness(),cameraDisposed:false,phase:GamePhase.TITLE,
    pendingCameraAction:null,cameraPausePhase:null,webcamProvider:{clear:()=>guardsCleared++},
    toggleCamera:()=>{starts++;s.cameraStatus='loading';},pushHud:()=>{},triggerCallout:()=>{},sound:{setAmbianceIntensity:()=>{}}});
  s.requestCameraThen(()=>actions++);
  expect(starts).toBe(1);expect(actions).toBe(0);
  s.cameraStatus='active';s.runCameraReadyAction();expect(actions).toBe(0);
  for(now of [100,145]){s.cameraReadiness.observe(1,now);s.runCameraReadyAction();}
  expect(actions).toBe(0);
  now=190;s.cameraReadiness.observe(2,now);s.runCameraReadyAction();s.runCameraReadyAction();
  expect(actions).toBe(1);expect(guardsCleared).toBe(1);expect(s.pendingCameraAction).toBeNull();
  s.cameraReadiness.reset();s.requestCameraThen(()=>actions++,true);
  expect(actions).toBe(2);expect(starts).toBe(1);
  s.requestCameraThen(()=>actions++);
  s.pendingCameraAction=null; // lobby dismissed before hands appeared
  for(now of [300,345,390])s.cameraReadiness.observe(2,now);
  s.runCameraReadyAction();expect(actions).toBe(2);
  s.cameraPausePhase=GamePhase.PLAYING;s.phase=GamePhase.PAUSED;
  document.hidden=true;s.runCameraReadyAction();expect(s.phase).toBe(GamePhase.PAUSED);
  document.hidden=false;s.runCameraReadyAction();expect(s.phase).toBe(GamePhase.PLAYING);
});

test('public camera readiness waits for both pinned fighters before entering',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const body=source.slice(source.indexOf('  private cameraUsable('),source.indexOf('  private cancelCamera('));
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class GateMethods {\n'+body+'\n}');
  let now=100, actions=0, loads=0, ready=false;
  const GateMethods=new Function('GamePhase','document','performance','STATIC_BETA',js+'; return GateMethods')(GamePhase,{hidden:false},{now:()=>now},true);
  const s:any=new GateMethods();
  Object.assign(s,{cameraStatus:'active',cameraReadiness:new CameraReadiness(),cameraDisposed:false,phase:GamePhase.TITLE,
    pendingCameraAction:null,cameraPausePhase:null,webcamProvider:{clear:()=>{}},
    publicFightersReady:()=>ready,preparePublicFighters:()=>loads++,pushHud:()=>{},triggerCallout:()=>{},sound:{setAmbianceIntensity:()=>{}}});
  for(now of [100,145,190])s.cameraReadiness.observe(2,now);
  s.requestCameraThen(()=>actions++);
  expect(loads).toBe(1);expect(actions).toBe(0);expect(s.pendingCameraAction).not.toBeNull();
  ready=true;s.runCameraReadyAction();s.runCameraReadyAction();
  expect(actions).toBe(1);expect(s.pendingCameraAction).toBeNull();
});

test('camera status distinguishes initialized from ready, waiting, permission denial and spectator UI',()=>{
  const s={cameraStatus:'active',cameraReady:false,cameraWaiting:true,handsDetected:0};
  expect(cameraReadinessMessage(s)).toContain('waiting');
  expect(cameraReadinessMessage({...s,handsDetected:1})).toContain('Hold');
  expect(cameraReadinessMessage({...s,cameraReady:true,handsDetected:2})).toContain('both hands');
  expect(cameraReadinessMessage({...s,cameraStatus:'denied'})).toContain('permission');
  expect(cameraReadinessMessage({...s,cameraStatus:'off'})).toContain('Camera off');
});

test('anonymous lobby sends the chosen nickname, renders it as text and remains visible while waiting', async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const create=source.slice(source.indexOf('      onServerCreateRoom:'),source.indexOf('      onServerSwitchTeam:'));
  expect(create.match(/name: nickname,/g)?.length).toBe(2);
  expect(create).toContain("const nickname = this.net.localName || 'Fighter';");
  expect(create).not.toContain('this.save.fighterProfile.name');
  const modal=await Bun.file(new URL('../src/onlineRoomModal.ts',import.meta.url)).text();
  const start=modal.slice(modal.indexOf("this.srvStartBtn.addEventListener('click'"),modal.indexOf("this.srvLeaveBtn.addEventListener('click'"));
  expect(start).not.toContain('this.close()');
  expect(modal).toContain("textContent = f.name +");
  expect(modal).not.toContain('${f.name}');
});


test('runtime camera recovery pauses an active solo round and only fresh readiness resumes it',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const body=source.slice(source.indexOf('  private pauseForCameraStatus('),source.indexOf('  private cancelCamera('));
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class GateMethods {\n'+body+'\n}');
  let now=100, releases=0, clears=0;const callouts:string[]=[];
  const document={hidden:false}, performance={now:()=>now};
  const GateMethods=new Function('GamePhase','document','performance','STATIC_BETA',js+'; return GateMethods')(GamePhase,document,performance,false);
  const s:any=new GateMethods();
  Object.assign(s,{cameraStatus:'loading',cameraReadiness:new CameraReadiness(),cameraDisposed:false,
    phase:GamePhase.TITLE,mode:'solo',pendingCameraAction:null,cameraPausePhase:null,
    webcamProvider:{clear:()=>clears++},releaseNetworkInput:()=>releases++,pushHud:()=>{},
    triggerCallout:(c:string)=>callouts.push(c),sound:{setAmbianceIntensity:()=>{}}});
  s.pauseForCameraStatus('loading','Loading Hand AI...');
  expect(s.phase).toBe(GamePhase.TITLE);expect(releases).toBe(0);
  s.phase=GamePhase.PLAYING;
  s.pauseForCameraStatus('loading','Loading Hand AI...');
  expect(s.phase).toBe(GamePhase.PLAYING);expect(releases).toBe(0);
  s.pauseForCameraStatus('loading','Recovering hand tracking');
  expect(s.phase).toBe(GamePhase.PAUSED);expect(s.cameraPausePhase).toBe(GamePhase.PLAYING);expect(releases).toBe(1);
  expect(callouts).toEqual(['RECOVERING HAND TRACKING']);
  s.pauseForCameraStatus('loading','Recovering hand tracking');expect(releases).toBe(1);
  s.cameraStatus='active';s.runCameraReadyAction();expect(s.phase).toBe(GamePhase.PAUSED);
  for(now of [100,145]){s.cameraReadiness.observe(2,now);s.runCameraReadyAction();expect(s.phase).toBe(GamePhase.PAUSED);}
  now=190;s.cameraReadiness.observe(1,now);s.runCameraReadyAction();
  expect(s.phase).toBe(GamePhase.PLAYING);expect(s.cameraPausePhase).toBeNull();expect(clears).toBe(1);
  // Automatic retry cannot steal a manually paused round or reopen the title.
  for(const phase of [GamePhase.PAUSED,GamePhase.TITLE]){
    s.phase=phase;s.pauseForCameraStatus('loading','Recovering hand tracking');s.runCameraReadyAction();
    expect(s.phase).toBe(phase);expect(s.cameraPausePhase).toBeNull();
  }
  // Remote simulation keeps its own authoritative clock.
  for(const mode of ['online','server_arena']){
    s.mode=mode;s.phase=GamePhase.PLAYING;s.pauseForCameraStatus('loading','Recovering hand tracking');
    expect(s.phase).toBe(GamePhase.PLAYING);expect(s.cameraPausePhase).toBeNull();
  }
  expect(releases).toBe(1);
  expect(cameraReadinessMessage({cameraStatus:'loading',cameraReady:false,cameraWaiting:true,handsDetected:0,gestureLabel:'Recovering hand tracking'})).toContain('Recovering');
});


test('active waiting-for-data status pauses solo rounds, gates even no-hands training and preserves manual/online phases',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const body=source.slice(source.indexOf('  private pauseForCameraStatus('),source.indexOf('  private cancelCamera('));
  const js=new Bun.Transpiler({loader:'ts'}).transformSync('class GateMethods {\n'+body+'\n}');
  let now=100,releases=0,clears=0,recovering=true;
  const callouts:string[]=[];
  const GateMethods=new Function('GamePhase','document','performance','STATIC_BETA',js+'; return GateMethods')(GamePhase,{hidden:false},{now:()=>now},false);
  const s:any=new GateMethods();
  Object.assign(s,{cameraStatus:'active',cameraReadiness:new CameraReadiness(),cameraDisposed:false,phase:GamePhase.PLAYING,mode:'solo',
    pendingCameraAction:null,cameraPausePhase:null,gesture:{isDataRecovering:()=>recovering},
    webcamProvider:{clear:()=>clears++},releaseNetworkInput:()=>releases++,pushHud:()=>{},
    triggerCallout:(c:string)=>callouts.push(c),sound:{setAmbianceIntensity:()=>{}}});
  s.pauseForCameraStatus('active','Waiting for camera frames');
  expect(s.phase).toBe(GamePhase.PAUSED);expect(releases).toBe(1);expect(s.cameraPausePhase).toBe(GamePhase.PLAYING);
  expect(callouts).toEqual(['WAITING FOR FRESH CAMERA FRAMES']);
  expect(s.cameraUsable(true)).toBeFalse();
  for(now of [100,145]){s.cameraReadiness.observe(1,now);s.runCameraReadyAction();expect(s.phase).toBe(GamePhase.PAUSED);}
  now=190;recovering=false;s.cameraReadiness.observe(1,now);s.runCameraReadyAction();
  expect(s.phase).toBe(GamePhase.PLAYING);expect(s.cameraPausePhase).toBeNull();expect(clears).toBe(1);
  // A second recovery must not reopen a user-paused round or initial title.
  recovering=true;s.cameraReadiness.reset();
  for(const phase of [GamePhase.PAUSED,GamePhase.TITLE]){
    s.phase=phase;s.pauseForCameraStatus('active','Waiting for camera frames');s.runCameraReadyAction();
    expect(s.phase).toBe(phase);expect(s.cameraPausePhase).toBeNull();
  }
  for(const mode of ['online','server_arena']){
    s.mode=mode;s.phase=GamePhase.PLAYING;s.pauseForCameraStatus('active','Waiting for camera frames');
    expect(s.phase).toBe(GamePhase.PLAYING);expect(s.cameraPausePhase).toBeNull();
  }
  // The actual game callback must clear stale readiness/held input, even
  // though the real detector remains active and continues polling.
  const callback=source.slice(source.indexOf("const waitingForData = status === 'active'"),source.indexOf('this.pauseForCameraStatus(status, label);'));
  expect(callback).toContain("if (status !== 'active' || waitingForData)");
  expect(callback).toContain('this.cameraReadiness.reset()');
  expect(callback).toContain('this.webcamProvider?.clear()');
  expect(callback).toContain('if (!waitingForData) this.runCameraReadyAction()');
  const label=cameraReadinessMessage({cameraStatus:'error',cameraReady:false,cameraWaiting:true,handsDetected:0,gestureLabel:'No fresh camera frames — retry'});
  expect(label).toBe('No fresh camera frames · retry');expect(label).not.toContain('permission');
});
