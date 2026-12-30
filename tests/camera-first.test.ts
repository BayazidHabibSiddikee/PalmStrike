import { afterEach, beforeEach, expect, test } from 'bun:test';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { GestureEngine } from '../src/gestureEngine.ts';
import { PendingCameraCapture, CAMERA_FRAME_MAX_AGE_MS, CAMERA_DATA_RECOVERY_LIMIT_MS } from '../src/input/cameraCapture.ts';
import { InputHub } from '../src/input/inputHub.ts';
import { WebcamHandProvider } from '../src/input/webcamProvider.ts';
import { MoveType } from '../src/types.ts';
import { AuthoritativeRoomClient } from '../src/authoritativeClient.ts';

function deferred<T>() {
  let resolve!: (v:T)=>void, reject!: (err:unknown)=>void;
  const promise = new Promise<T>((r,j)=>{resolve=r;reject=j;});
  return {promise,resolve,reject};
}
class FakeTrack extends EventTarget {
  readyState = 'live';
  stopped = 0;
  stop() { this.stopped++; this.readyState='ended'; }
  end() { this.readyState='ended'; this.dispatchEvent(new Event('ended')); }
}
function fakeStream(withAudio=false) {
  const video = new FakeTrack(), audio = new FakeTrack();
  const stream = {
    getTracks: () => withAudio ? [video,audio] : [video],
    getVideoTracks:()=>[video],
    getAudioTracks:()=>withAudio ? [audio] : [],
  } as unknown as MediaStream;
  return {stream,video,audio};
}
const flush = async()=>{for(let i=0;i<8;i++) await Promise.resolve();};
let clock=1000, video:any, draws:any[], intervals:Set<number>, nextTimer=0;
let engine:GestureEngine;
const originals = {document:globalThis.document,window:globalThis.window,
  resolver:FilesetResolver.forVisionTasks,create:HandLandmarker.createFromOptions,
  now:performance.now};
let detector:any;
beforeEach(()=>{
  clock=1000; draws=[]; intervals=new Set(); nextTimer=0;
  video={srcObject:null,readyState:2,videoWidth:320,videoHeight:240,currentTime:0,play:()=>Promise.resolve()};
  const ctx:any=new Proxy({drawImage:(...args:any[])=>draws.push(args[0]),getImageData:()=>({data:new Uint8Array(4)}),
    clearRect:()=>{},fillRect:()=>{}},{get:(o,k)=>k in o?o[k]:()=>{}});
  Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:{createElement:(type:string)=>type==='video'?video:{width:24,height:18,getContext:()=>ctx}}});
  Object.defineProperty(globalThis,'window',{configurable:true,writable:true,value:{setInterval:()=>{intervals.add(++nextTimer);return nextTimer;},clearInterval:(id:number)=>intervals.delete(id)}});
  Object.defineProperty(performance,'now',{configurable:true,value:()=>clock});
  FilesetResolver.forVisionTasks=async()=>({} as any);
  detector={close:()=>{},detectForVideo:()=>({landmarks:[],handedness:[]})};
  HandLandmarker.createFromOptions=async()=>detector;
  engine=new GestureEngine(()=>{},()=>{});
});
afterEach(()=>{
  engine?.dispose();
  FilesetResolver.forVisionTasks=originals.resolver;
  HandLandmarker.createFromOptions=originals.create;
  Object.defineProperty(performance,'now',{configurable:true,value:originals.now});
  Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:originals.document});
  Object.defineProperty(globalThis,'window',{configurable:true,writable:true,value:originals.window});
});

test('cancelled permission stream is stopped even before a slow model import can finish', async ()=>{
  const d=deferred<MediaStream>(), c=new PendingCameraCapture(d.promise), a=fakeStream();
  c.cancel();d.resolve(a.stream);
  expect(await c.take()).toBeNull();expect(a.video.stopped).toBe(1);
  const b=fakeStream(), c2=new PendingCameraCapture(Promise.resolve(b.stream));
  await flush();c2.cancel();expect(b.video.stopped).toBe(1);expect(await c2.take()).toBeNull();
  const c3=new PendingCameraCapture(Promise.resolve(a.stream));
  expect(await c3.take()).toBe(a.stream);c3.cancel();expect(a.video.stopped).toBe(1);
});

test('old video.play completion cannot stop a newer live camera; extra stream is closed',async()=>{
  const d=deferred<void>(), a=fakeStream(),b=fakeStream(true);
  video.play=()=>d.promise;
  const first=engine.start(a.stream); await flush();
  engine.stop(); video.play=()=>Promise.resolve();
  await engine.start(b.stream); expect(engine.getStatus()).toBe('active');
  d.resolve(); await first;
  expect(a.video.stopped).toBe(1);expect(b.video.stopped).toBe(0);
  expect(b.audio.stopped).toBe(1);expect(video.srcObject).toBe(b.stream);expect(intervals.size).toBe(1);
  const extra=fakeStream();await engine.start(extra.stream);expect(extra.video.stopped).toBe(1);
});

test('late GPU detector is disposed without replacing the current detector',async()=>{
  const d=deferred<any>(),a=fakeStream(),b=fakeStream();
  let firstClosed=0,currentClosed=0, n=0;
  const newer={close:()=>currentClosed++,detectForVideo:()=>({landmarks:[]})};
  HandLandmarker.createFromOptions=async()=>++n===1?d.promise:newer as any;
  const first=engine.start(a.stream);await flush();expect(n).toBe(1);
  engine.stop();await engine.start(b.stream);
  d.resolve({close:()=>firstClosed++});await first;
  expect(firstClosed).toBe(1);expect(currentClosed).toBe(0);expect(b.video.stopped).toBe(0);
  expect((engine as any).landmarker).toBe(newer);
});

test('GPU failure falls back to CPU only for the current generation',async()=>{
  const delegates:string[]=[];
  HandLandmarker.createFromOptions=async(_vision,options)=>{
    const delegate=options.baseOptions?.delegate??'';delegates.push(delegate);
    if(delegate==='GPU')throw Error('unsupported');
    return detector;
  };
  await engine.start(fakeStream().stream);
  expect(delegates).toEqual(['GPU','CPU']);expect(engine.getStatus()).toBe('active');
  engine.dispose(); engine=new GestureEngine(()=>{},()=>{});
  const d=deferred<any>(); delegates.length=0;
  HandLandmarker.createFromOptions=async(_vision,options)=>{delegates.push(options.baseOptions?.delegate??'');return d.promise;};
  const a=fakeStream(),first=engine.start(a.stream);await flush();
  engine.stop();d.reject(Error('cancelled'));await first;
  expect(delegates).toEqual(['GPU']);expect(a.video.stopped).toBe(1);
  expect(engine.getStatus()).toBe('off');
});

test('hardware camera removal closes capture and clears gestures',async()=>{
  const a=fakeStream();await engine.start(a.stream);
  Object.assign((engine as any).lastSnapshot,{moveX:1,moveZ:-1,handsDetected:2});
  a.video.end();
  expect(engine.getStatus()).toBe('error');expect(engine.getSnapshot().moveX).toBe(0);
  expect(engine.getSnapshot().handsDetected).toBe(0);expect(video.srcObject).toBeNull();expect(intervals.size).toBe(0);
});

test('frozen frames reset all gesture history; recovery requires a genuinely new video timestamp',async()=>{
  const a=fakeStream();await engine.start(a.stream);
  let n=0;detector.detectForVideo=()=>{n++;return {landmarks:[],handedness:[]};};
  const e=engine as any;
  e.processFrame();expect(n).toBe(1);
  Object.assign(e.lastSnapshot,{moveX:1,moveZ:-1,handsDetected:2});
  e.prevHands.set('Left',{time:clock}); clock+=CAMERA_FRAME_MAX_AGE_MS+1;
  e.processFrame();expect(n).toBe(1);expect(e.prevHands.size).toBe(0);
  expect(engine.getSnapshot().moveX).toBe(0);
  expect(engine.getSnapshot().label).toBe('Waiting for camera frames');
  video.currentTime=1;e.processFrame();expect(n).toBe(2);
  expect(engine.getSnapshot().label).toBe('Show Hands');
  expect(engine.isDataRecovering()).toBeFalse();
  for(let t=2;t<=3;t++){clock+=50;video.currentTime=t;e.processFrame();}
  expect(engine.getSnapshot().label).toBe('Show Hands');
  clock+=50;video.currentTime=4;e.processFrame();
  expect(engine.getSnapshot().label).toBe('Show Hands');
});

test('live preview draws only skeleton; calibration can show local video and stopping blanks it',async()=>{
  const a=fakeStream();await engine.start(a.stream);
  const ctx:any=new Proxy({drawImage:(v:any)=>draws.push(v),clearRect:()=>{}},{get:(o,k)=>k in o?o[k]:()=>{}});
  engine.attachCanvas({width:320,height:240,getContext:()=>ctx} as any);
  const e=engine as any;
  draws=[]; e.drawPip([],'Show Hands',0,0,'none','none');expect(draws).toEqual([]);
  engine.setCalibrationOverlay(true);
  e.drawPip([],'Show Hands',0,0,'none','none');expect(draws).toEqual([video]);
  engine.setCalibrationOverlay(false);draws=[];
  e.drawPip([],'Show Hands',0,0,'none','none');expect(draws).toEqual([]);
  engine.stop();expect(video.srcObject).toBeNull();
});

test('provider clears attacks, movement and guard when tracking is stale or inactive',async()=>{
  await engine.start(fakeStream().stream);
  const provider=new WebcamHandProvider(engine), e=engine as any;
  Object.assign(e.lastSnapshot,{handsDetected:2,moveX:0.7,moveZ:0.3,leftPower:1,timestamp:clock});
  provider.pushGestureEdge(MoveType.BLOCK,false);
  provider.pushGestureEdge(MoveType.LEFT_PUNCH,true);
  expect(provider.poll(0,clock)?.guardHeld).toBe(false);
  provider.pushGestureEdge(MoveType.LEFT_PUNCH,true);
  clock+=CAMERA_FRAME_MAX_AGE_MS+1;
  expect(provider.poll(0,clock)).toBeNull();
  Object.assign(e.lastSnapshot,{timestamp:clock,handsDetected:2});
  const fresh=provider.poll(0,clock)!;expect(fresh.actions).toEqual([]);expect(fresh.guardHeld).toBe(false);
  provider.pushGestureEdge(MoveType.LEFT_PUNCH,true);
  Object.assign(e.lastSnapshot,{handsDetected:0});
  expect(provider.poll(0,clock)).toBeNull();
  engine.stop();expect(provider.poll(0,clock)).toBeNull();
});

test('source connection keeps camera data local and permission only from explicit enable path',async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const hud=await Bun.file(new URL('../src/hud.ts',import.meta.url)).text();
  expect(source).toContain('audio: false');
  expect(source).toContain('this.cameraCapture?.cancel()');
  expect(source).toContain("window.addEventListener('pagehide', this.onPageHideBound)");
  expect(hud).toContain('<summary>Optional local controls</summary>');
  expect(hud).toContain('opponents see your fighter, not your video');
});

test('actual multiplayer input serializer never sends extra video, landmarks or microphone fields',()=>{
  const client=new AuthoritativeRoomClient(()=>{},undefined,'https://example.invalid');
  const packets:any[]=[];
  (client as any).ws={readyState:WebSocket.OPEN,send:(value:string)=>packets.push(JSON.parse(value))};
  (client as any).state.connected=true;
  client.sendInput({moveX:0.12345,moveZ:-0.5,action:MoveType.LEFT_PUNCH,pressed:true,
    blocking:false,strongGuard:false,video:'private image',landmarks:[{x:1}],audio:'private audio'} as any);
  expect(packets).toHaveLength(1);
  expect(Object.keys(packets[0]).sort()).toEqual(['action','blocking','moveX','moveZ','pressed','seq','strongGuard','type']);
  expect(packets[0].moveX).toBe(0.123);
});

test('inference arriving after the freshness deadline cannot publish a gesture or reused frame', async () => {
  await engine.start(fakeStream().stream);
  const e=engine as any;
  Object.assign(e.lastSnapshot,{handsDetected:2,moveX:1,moveZ:1,timestamp:clock});
  let calls=0;
  detector.detectForVideo=()=>{calls++;clock+=CAMERA_FRAME_MAX_AGE_MS+1;return {landmarks:[],handedness:[]};};
  e.processFrame();
  expect(engine.getSnapshot().handsDetected).toBe(0);
  expect(engine.getSnapshot().moveX).toBe(0);
  expect(engine.getSnapshot().label).toBe('Waiting for camera frames');
  e.processFrame();
  expect(calls).toBe(1);
  video.currentTime=1;
  detector.detectForVideo=()=>{calls++;return {landmarks:[],handedness:[]};};
  e.processFrame();
  expect(calls).toBe(2);
  expect(engine.getSnapshot().label).toBe('Show Hands');
  expect(engine.isDataRecovering()).toBeFalse();
  for(let t=2;t<=3;t++){clock+=50;video.currentTime=t;e.processFrame();}
  expect(engine.isDataRecovering()).toBeFalse();
  expect(engine.getSnapshot().label).toBe('Show Hands');
});

test('software renderer prefers CPU inference and retains guarded GPU fallback',async()=>{
  engine.dispose();engine=new GestureEngine(()=>{},()=>{},undefined,undefined,true);
  const delegates:string[]=[];
  HandLandmarker.createFromOptions=async(_vision,options)=>{
    const delegate=options.baseOptions?.delegate??'';delegates.push(delegate);
    if(delegate==='CPU')throw Error('unsupported');
    return detector;
  };
  await engine.start(fakeStream().stream);
  expect(delegates).toEqual(['CPU','GPU']);
  expect(engine.getStatus()).toBe('active');
});

test('worker camera owns one capture; stopping closes late bitmap without sending or reopening',async()=>{
  const {HandWorkerClient}=await import('../src/input/handWorkerClient.ts');
  const originalCreate=HandWorkerClient.create;
  const canvasDesc=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
  const bitmapDesc=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  let captures=0,closed=0,workerClosed=0,sends=0;
  const capture=deferred<ImageBitmap>();
  Object.defineProperty(globalThis,'OffscreenCanvas',{configurable:true,value:class{}});
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:()=>{captures++;return capture.promise;}});
  HandWorkerClient.create=()=>({start:async()=>{},close:()=>workerClosed++,detect:async()=>{sends++;return {landmarks:[],handedness:[]};}} as unknown as InstanceType<typeof HandWorkerClient>);
  try{
    video.videoHeight=240;
    const a=fakeStream();await engine.start(a.stream);
    const e=engine as any;
    expect(engine.getStatus()).toBe('active');
    e.processFrame();video.currentTime=1;e.processFrame();
    expect(captures).toBe(1);
    engine.stop();
    capture.resolve({close:()=>closed++} as unknown as ImageBitmap);
    await flush();
    expect(sends).toBe(0);expect(closed).toBe(1);
    expect(workerClosed).toBe(1);expect(a.video.stopped).toBe(1);expect(engine.getStatus()).toBe('off');
  }finally{
    HandWorkerClient.create=originalCreate;
    if(canvasDesc)Object.defineProperty(globalThis,'OffscreenCanvas',canvasDesc);else Reflect.deleteProperty(globalThis,'OffscreenCanvas');
    if(bitmapDesc)Object.defineProperty(globalThis,'createImageBitmap',bitmapDesc);else Reflect.deleteProperty(globalThis,'createImageBitmap');
  }
});

test('lighting pixel readback is limited to explicit calibration, not live combat',async()=>{
 await engine.start(fakeStream().stream);const e=engine as any;
 draws=[];e.processFrame();expect(draws).toEqual([]);
 engine.setCalibrationOverlay(true);video.currentTime=1;clock+=300;
 e.processFrame();expect(draws).toContain(video);
});

test('public exit-to-title cancels camera generation after leaving combat, without cancelling pause', async()=>{
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const exit=source.slice(source.indexOf('  private returnToTitle(): void {'),source.indexOf('  private syncLandscape(): boolean {'));
  expect(exit).toContain('this.pendingCameraAction = null;');
  expect(exit).toContain('this.cameraPausePhase = null;');
  expect(exit).toContain('if (STATIC_BETA) this.cancelCamera();');
  expect(exit.indexOf('this.phase = GamePhase.TITLE;')).toBeLessThan(exit.indexOf('this.cancelCamera();'));
  const cancel=source.slice(source.indexOf('  private cancelCamera(): void {'),source.indexOf('  private async toggleCamera(): Promise<void> {'));
  for(const operation of ['this.cameraRequestGeneration++','this.cameraReadiness.reset()','this.cameraHandCount = 0','this.cameraCapture?.cancel()','this.gesture?.stop()'])expect(cancel).toContain(operation);
  const pause=source.slice(source.indexOf('      onTogglePause:'),source.indexOf('      onReturnTitle:'));
  expect(pause).not.toContain('this.cancelCamera()');
});


function trackedFist(x:number,z=0,label='Right') {
  const landmarks=Array.from({length:21},()=>({x:1-x,y:0.65,z,visibility:1}));
  landmarks[0].y=0.75;
  for(const i of [5,9,13,17])landmarks[i].y=0.65;
  for(const i of [6,10,14,18])landmarks[i].y=0.61;
  for(const i of [8,12,16,20])landmarks[i].y=0.67;
  return {landmarks:[landmarks],handedness:[[{categoryName:label,displayName:label,score:0.95,index:0}]]};
}

test('one-hand gesture remains responsive but label flips, gaps and wrist-relative Z do not create phantom strikes', async()=>{
  await engine.start(fakeStream().stream);
  const e=engine as any;
  const frame=(reading:any,dt=50)=>{clock+=dt; e.applyReading(reading,clock);return engine.getSnapshot();};
  const first=frame(trackedFist(0.30));
  expect(first.handsDetected).toBe(1);expect(first.leftPose).toBe('fist');
  expect(first.leftPower).toBe(0);
  const flipped=frame(trackedFist(0.301,-0.10,'Left'));
  expect(flipped.leftPose).toBe('fist');expect(flipped.rightPose).toBe('none');
  expect(flipped.move).toBe(MoveType.NONE);expect(flipped.leftPower).toBe(0);
  const punch=frame(trackedFist(0.36,-0.10,'Left'));
  expect(punch.move).toBe(MoveType.LEFT_PUNCH);
  const empty=frame({landmarks:[],handedness:[]});
  expect(empty.handsDetected).toBe(0);expect(empty.leftPower).toBe(0);expect(empty.move).toBe(MoveType.NONE);
  const returned=frame(trackedFist(0.42,-0.1,'Left'),100);
  expect(returned.leftPose).toBe('fist');expect(returned.leftPower).toBe(0);expect(returned.move).toBe(MoveType.NONE);
});

test('camera requests earlier full-frame 320 by 240 ideals and never microphone input', async()=>{
  const {HAND_CAMERA_CONSTRAINTS}=await import('../src/input/cameraCapture.ts');
  expect(HAND_CAMERA_CONSTRAINTS).toEqual({width:{ideal:320},height:{ideal:240},frameRate:{ideal:30},facingMode:'user'});
  const source=await Bun.file(new URL('../src/index.ts',import.meta.url)).text();
  const gesture=await Bun.file(new URL('../src/gestureEngine.ts',import.meta.url)).text();
  expect(source).toContain('video: HAND_CAMERA_CONSTRAINTS,\n          audio: false');
  expect(gesture).toContain('video: HAND_CAMERA_CONSTRAINTS,\n        audio: false');
});

test('slow worker result lowers the next capture resolution without accepting stale input',async()=>{
  const {HandWorkerClient}=await import('../src/input/handWorkerClient.ts');
  const originalCreate=HandWorkerClient.create;
  const canvasDesc=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
  const bitmapDesc=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  const requested:number[][]=[];
  let detects=0;
  Object.defineProperty(globalThis,'OffscreenCanvas',{configurable:true,value:class{}});
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:(_video:any,options?:any)=>{
    requested.push(options?[options.resizeWidth,options.resizeHeight]:[640,480]);
    return Promise.resolve({close:()=>{}});
  }});
  HandWorkerClient.create=()=>({start:async()=>{},close:()=>{},detect:async()=>{
    detects++;clock+=CAMERA_FRAME_MAX_AGE_MS+1;return trackedFist(0.3);
  }}) as unknown as InstanceType<typeof HandWorkerClient>;
  try{
    video.videoWidth=640;video.videoHeight=480;
    await engine.start(fakeStream().stream);const e=engine as any;
    for(let i=0;i<3;i++){
      clock+=20;video.currentTime=i+1;e.processFrame();await flush();
      expect(engine.getSnapshot().handsDetected).toBe(0);
      expect(engine.getSnapshot().move).toBe(MoveType.NONE);
    }
    expect(detects).toBe(3);
    expect(requested).toEqual([[640,480],[480,360],[320,240]]);
  }finally{
    HandWorkerClient.create=originalCreate;
    if(canvasDesc)Object.defineProperty(globalThis,'OffscreenCanvas',canvasDesc);else Reflect.deleteProperty(globalThis,'OffscreenCanvas');
    if(bitmapDesc)Object.defineProperty(globalThis,'createImageBitmap',bitmapDesc);else Reflect.deleteProperty(globalThis,'createImageBitmap');
  }
});


test('stalled inference restarts one CPU-first worker at minimum full-frame size, then uses adaptive fallback',async()=>{
  const {HandWorkerClient}=await import('../src/input/handWorkerClient.ts');
  const originalCreate=HandWorkerClient.create;
  const canvasDesc=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
  const bitmapDesc=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  const requested:number[][]=[], starts:boolean[]=[], timeouts:(number|undefined)[]=[], calls:number[]=[];
  const closed:number[]=[];
  let nextWorker=0;
  Object.defineProperty(globalThis,'OffscreenCanvas',{configurable:true,value:class{}});
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:(_video:any,options?:any)=>{
    requested.push(options?[options.resizeWidth,options.resizeHeight]:[640,480]);
    return Promise.resolve({close:()=>{}});
  }});
  HandWorkerClient.create=(timeout?:number)=>{
    const id=nextWorker++;timeouts.push(timeout);
    return {start:async(cpuFirst:boolean)=>{starts.push(cpuFirst);},close:()=>closed.push(id),
      detect:async()=>{calls.push(id);if(calls.length===2)return trackedFist(0.3);throw Error('Worker inference timed out');},
    } as unknown as InstanceType<typeof HandWorkerClient>;
  };
  try{
    video.videoWidth=640;video.videoHeight=480;
    const capture=fakeStream();await engine.start(capture.stream);const e=engine as any;
    const step=async(t:number)=>{video.currentTime=t;e.processFrame();for(let i=0;i<6;i++)await flush();};
    await step(1);
    expect(nextWorker).toBe(2);expect(timeouts).toEqual([undefined,30000]);expect(starts).toEqual([false,true]);
    expect(closed).toContain(0);expect(engine.getSnapshot().handsDetected).toBe(0);
    expect(intervals.size).toBe(1);expect(capture.video.stopped).toBe(0);
    await step(1);expect(calls).toEqual([0]); // don't reprocess a frozen frame after restart
    clock+=50;await step(2);expect(engine.getSnapshot().handsDetected).toBe(1);expect(engine.getSnapshot().leftPower).toBe(0);
    clock+=50;await step(3);expect(nextWorker).toBe(2);expect(closed).toContain(1);
    expect(engine.isWorkerTracking()).toBeFalse();expect(engine.getSnapshot().handsDetected).toBe(0);
    expect(requested).toEqual([[640,480],[320,240],[320,240]]);
    const inputs:any[]=[];
    detector.detectForVideo=(input:any)=>{inputs.push(input);return trackedFist(0.4);};
    clock+=50;await step(4);
    expect(inputs[0]).not.toBe(video);expect([inputs[0].width,inputs[0].height]).toEqual([320,240]);
    expect(engine.getSnapshot().leftPower).toBe(0);expect(engine.getSnapshot().handsDetected).toBe(1);
    expect(capture.video.stopped).toBe(0);
    engine.stop();expect(capture.video.stopped).toBe(1);expect(intervals.size).toBe(0);expect(e.mainCaptureCanvas).toBeNull();
  }finally{
    HandWorkerClient.create=originalCreate;
    if(canvasDesc)Object.defineProperty(globalThis,'OffscreenCanvas',canvasDesc);else Reflect.deleteProperty(globalThis,'OffscreenCanvas');
    if(bitmapDesc)Object.defineProperty(globalThis,'createImageBitmap',bitmapDesc);else Reflect.deleteProperty(globalThis,'createImageBitmap');
  }
});

test('stop during worker restart prevents late reactivation and closes the replacement',async()=>{
  const {HandWorkerClient}=await import('../src/input/handWorkerClient.ts');
  const originalCreate=HandWorkerClient.create;
  const canvasDesc=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
  const bitmapDesc=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  const restart=deferred<void>();let next=0,replacementClosed=0;
  Object.defineProperty(globalThis,'OffscreenCanvas',{configurable:true,value:class{}});
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:()=>Promise.resolve({close:()=>{}})});
  HandWorkerClient.create=()=>{const id=next++;return {start:()=>id===0?Promise.resolve():restart.promise,
    close:()=>{if(id===1)replacementClosed++;},detect:async()=>{throw Error('Worker failed');}} as unknown as InstanceType<typeof HandWorkerClient>;};
  try{
    const capture=fakeStream();await engine.start(capture.stream);
    video.currentTime=1;(engine as any).processFrame();for(let i=0;i<5;i++)await flush();
    expect(next).toBe(2);expect(engine.getStatus()).toBe('loading');expect(intervals.size).toBe(0);
    engine.stop();restart.resolve();for(let i=0;i<5;i++)await flush();
    expect(replacementClosed).toBeGreaterThanOrEqual(1);expect(capture.video.stopped).toBe(1);
    expect(engine.getSnapshot().handsDetected).toBe(0);expect(engine.getStatus()).toBe('off');expect(intervals.size).toBe(0);
  }finally{
    HandWorkerClient.create=originalCreate;
    if(canvasDesc)Object.defineProperty(globalThis,'OffscreenCanvas',canvasDesc);else Reflect.deleteProperty(globalThis,'OffscreenCanvas');
    if(bitmapDesc)Object.defineProperty(globalThis,'createImageBitmap',bitmapDesc);else Reflect.deleteProperty(globalThis,'createImageBitmap');
  }
});

test('synchronous inference feeds smaller full frames after stale results without emitting them',async()=>{
  await engine.start(fakeStream().stream);
  video.videoWidth=1280;video.videoHeight=720;
  const sizes:number[][]=[];
  detector.detectForVideo=(input:any)=>{sizes.push([input.videoWidth??input.width,input.videoHeight??input.height]);clock+=401;return trackedFist(.4);};
  for(let i=1;i<=3;i++){video.currentTime=i;(engine as any).processFrame();expect(engine.getSnapshot().handsDetected).toBe(0);expect(engine.getSnapshot().move).toBe(MoveType.NONE);}
  expect(sizes).toEqual([[640,360],[480,270],[320,180]]);
  detector.detectForVideo=()=>trackedFist(.3);
  video.currentTime=4;(engine as any).processFrame();expect(engine.getSnapshot().handsDetected).toBe(1);expect(engine.getSnapshot().leftPower).toBe(0);
});

function openHand(x:number,label:string,neutral=false) {
  const sample=trackedFist(x,0,label);
  const lm=sample.landmarks[0];
  // Construct explicit open-finger poses; neutral is between both curl thresholds.
  if(neutral)for(const i of [6,10,14,18])lm[i].y=0.58;
  for(const i of [8,12,16,20])lm[i].y=neutral?0.56:0.46;
  return sample;
}
function joinHands(...samples:ReturnType<typeof trackedFist>[]) {
  return {landmarks:samples.flatMap(s=>s.landmarks),handedness:samples.flatMap(s=>s.handedness)};
}

test('sustained fresh two-hand input steers each direction, with guard, loss and recovery tested separately',async()=>{
  engine.dispose();
  let provider:WebcamHandProvider;
  engine=new GestureEngine((move,edge)=>provider?.pushGestureEdge(move,edge),()=>{});
  provider=new WebcamHandProvider(engine);
  await engine.start(fakeStream().stream);
  const frame=(reading:any,dt=50)=>{clock+=dt;(engine as any).applyReading(reading,clock);return {snapshot:engine.getSnapshot(),input:provider.poll(0,clock)};};
  const pair=(x:number,neutral=false)=>joinHands(openHand(x-.15,'Right'),openHand(x+.15,'Left',neutral));
  expect(frame(pair(.5)).snapshot.moveX).toBe(0);
  for(let i=0;i<5;i++)frame(pair(.32));
  for(let i=0;i<10;i++){
    const {snapshot,input}=frame(pair(.32));
    expect(snapshot.handsDetected).toBe(2);expect(input!.moveX).toBeLessThan(-.2);expect(input!.guardHeld).toBeFalse();expect(input!.actions).toEqual([]);
  }
  for(let i=0;i<5;i++)frame(pair(.68));
  for(let i=0;i<10;i++){
    const {snapshot,input}=frame(pair(.68));
    expect(snapshot.handsDetected).toBe(2);expect(input!.moveX).toBeGreaterThan(.2);expect(input!.guardHeld).toBeFalse();expect(input!.actions).toEqual([]);
  }
  const mixed=frame(pair(.68,true));
  expect(mixed.snapshot.rightPose).toBe('neutral');expect(mixed.input!.moveX).toBeGreaterThan(.2);expect(mixed.input!.guardHeld).toBeFalse();
  const lost=frame(openHand(.53,'Right'));
  expect(lost.snapshot.handsDetected).toBe(1);expect(lost.input!.moveX).toBe(0);
  // Reappearing fist at another position must not inherit velocity from an old slot.
  const returned=frame(joinHands(openHand(.53,'Right'),trackedFist(.84,0,'Left')),100);
  expect(returned.snapshot.handsDetected).toBe(2);expect(returned.snapshot.rightPower).toBe(0);
  expect(returned.input!.actions.some(a=>a.action!==MoveType.BLOCK&&a.action!==MoveType.STRONG_GUARD)).toBeFalse();
  clock+=CAMERA_FRAME_MAX_AGE_MS+1;expect(provider.poll(0,clock)).toBeNull();
  const fresh=frame(pair(.5));
  expect(fresh.snapshot.moveX).toBe(0);expect(fresh.input!.guardHeld).toBeFalse();expect(fresh.input!.actions).toEqual([]);
  const close=frame(joinHands(openHand(.45,'Right'),openHand(.55,'Left')));
  expect(close.input!.moveX).toBe(0);expect(close.input!.strongGuardHeld).toBeTrue();
});


test('successful 650ms worker replies reduce resolution, stay neutral without restart, and restore steering on the first timely frame',async()=>{
  const {HandWorkerClient}=await import('../src/input/handWorkerClient.ts');
  const originalCreate=HandWorkerClient.create;
  const canvasDesc=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
  const bitmapDesc=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  let latency=30, creates=0, closes=0;
  const sizes:number[][]=[], status:string[]=[], actions:MoveType[]=[];
  const pair=joinHands(openHand(.53,'Right'),openHand(.83,'Left'));
  Object.defineProperty(globalThis,'OffscreenCanvas',{configurable:true,value:class{}});
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:(_video:any,options?:any)=>{
    sizes.push(options?[options.resizeWidth,options.resizeHeight]:[640,480]);
    return Promise.resolve({close:()=>{}});
  }});
  HandWorkerClient.create=()=>{creates++;return {start:async()=>{},close:()=>{closes++;},
    detect:async()=>{clock+=latency;return pair;}} as unknown as InstanceType<typeof HandWorkerClient>;};
  try {
    engine.dispose();
    let provider:WebcamHandProvider;
    engine=new GestureEngine((move,isEdge)=>{if(isEdge)actions.push(move);provider?.pushGestureEdge(move,isEdge);},
      (state,label)=>{status.push(state+':'+label);if(label==='Waiting for camera frames')provider?.clear();});
    provider=new WebcamHandProvider(engine);
    const capture=fakeStream();video.videoWidth=640;video.videoHeight=480;
    await engine.start(capture.stream);
    const e=engine as any;
    let t=0;
    const frame=async()=>{clock+=30;video.currentTime=++t;e.processFrame();for(let i=0;i<6;i++)await flush();};
    await frame();expect(engine.getSnapshot().handsDetected).toBe(2);expect(engine.getSnapshot().moveX).toBeGreaterThan(.2);
    latency=650;
    for(let i=0;i<5;i++){
      await frame();
      expect(engine.isDataRecovering()).toBeTrue();expect(engine.getStatus()).toBe('active');
      expect(engine.getSnapshot().handsDetected).toBe(0);expect(engine.getSnapshot().moveX).toBe(0);
      expect(provider.poll(0,clock)).toBeNull();
    }
    expect(status.filter(s=>s==='active:Waiting for camera frames')).toHaveLength(1);
    expect(sizes).toEqual([[640,480],[640,480],[480,360],[320,240],[320,240],[320,240]]);
    expect(creates).toBe(1);expect(closes).toBe(0);expect(capture.video.stopped).toBe(0);
    latency=30;
    await frame();
    expect(engine.getSnapshot().handsDetected).toBe(2);expect(engine.getSnapshot().moveX).toBeGreaterThan(.2);
    expect(engine.getSnapshot().move).toBe(MoveType.NONE);
    expect(engine.isDataRecovering()).toBeFalse();
    expect(status.at(-1)).toBe('active:Ready');
    await frame();expect(engine.getSnapshot().moveX).toBeGreaterThan(.2);
    expect(actions).toEqual([]);expect(creates).toBe(1);expect(capture.video.stopped).toBe(0);
    // Repeated successful late inferences are slow, not a dead camera.
    latency=650;
    for(let i=0;i<30;i++)await frame();
    expect(engine.getStatus()).toBe('active');expect(engine.isDataRecovering()).toBeTrue();
    expect(engine.getSnapshot().handsDetected).toBe(0);expect(engine.getSnapshot().moveX).toBe(0);expect(actions).toEqual([]);
    expect(creates).toBe(1);expect(closes).toBe(0);expect(capture.video.stopped).toBe(0);expect(intervals.size).toBe(1);
    latency=30; for(let i=0;i<3;i++)await frame();
    expect(engine.isDataRecovering()).toBeFalse();
    await frame();expect(engine.getSnapshot().moveX).toBeGreaterThan(.2);
  } finally {
    HandWorkerClient.create=originalCreate;
    if(canvasDesc)Object.defineProperty(globalThis,'OffscreenCanvas',canvasDesc);else Reflect.deleteProperty(globalThis,'OffscreenCanvas');
    if(bitmapDesc)Object.defineProperty(globalThis,'createImageBitmap',bitmapDesc);else Reflect.deleteProperty(globalThis,'createImageBitmap');
  }
});

test('frozen video emits no fabricated frames and ends at a bounded manual retry',async()=>{
  engine.dispose();const statuses:string[]=[];
  engine=new GestureEngine(()=>{},(state,label)=>statuses.push(state+':'+label));
  const capture=fakeStream();await engine.start(capture.stream);
  const e=engine as any;let calls=0;
  detector.detectForVideo=()=>{calls++;return joinHands(openHand(.53,'Right'),openHand(.83,'Left'));};
  e.processFrame();expect(calls).toBe(1);expect(engine.getSnapshot().moveX).toBeGreaterThan(.2);
  clock+=CAMERA_FRAME_MAX_AGE_MS+1;e.processFrame();
  expect(engine.isDataRecovering()).toBeTrue();expect(engine.getSnapshot().handsDetected).toBe(0);
  expect(engine.getSnapshot().moveX).toBe(0);expect(calls).toBe(1);
  expect(statuses.at(-1)).toBe('active:Waiting for camera frames');
  clock+=CAMERA_DATA_RECOVERY_LIMIT_MS-1;e.processFrame();
  expect(engine.getStatus()).toBe('active');expect(calls).toBe(1);expect(capture.video.stopped).toBe(0);
  clock+=1;e.processFrame();
  expect(engine.getStatus()).toBe('error');expect(engine.getSnapshot().label).toBe('No fresh camera frames — retry');
  expect(calls).toBe(1);expect(capture.video.stopped).toBe(1);expect(intervals.size).toBe(0);
  // Explicit user retry starts a new generation; no stale ready state is inherited.
  const next=fakeStream();video.currentTime=0;await engine.start(next.stream);
  expect(engine.isDataRecovering()).toBeFalse();expect(engine.getStatus()).toBe('active');
  e.processFrame();expect(calls).toBe(2);expect(next.video.stopped).toBe(0);
});

test('late successful worker result after stopping data recovery cannot publish or reopen capture',async()=>{
  const {HandWorkerClient}=await import('../src/input/handWorkerClient.ts');
  const originalCreate=HandWorkerClient.create;
  const canvasDesc=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas');
  const bitmapDesc=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
  const pending=deferred<any>();let calls=0, closes=0;
  Object.defineProperty(globalThis,'OffscreenCanvas',{configurable:true,value:class{}});
  Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:()=>Promise.resolve({close:()=>{}})});
  HandWorkerClient.create=()=>({start:async()=>{},close:()=>{closes++;},detect:async()=>{
    calls++;if(calls===1){clock+=650;return trackedFist(.3);}return pending.promise;
  }}) as unknown as InstanceType<typeof HandWorkerClient>;
  try{
    const capture=fakeStream();await engine.start(capture.stream);
    const e=engine as any;
    video.currentTime=1;e.processFrame();for(let i=0;i<4;i++)await flush();
    expect(engine.isDataRecovering()).toBeTrue();
    clock+=50;video.currentTime=2;e.processFrame();for(let i=0;i<4;i++)await flush();
    expect(calls).toBe(2);expect(engine.isWorkerFramePending()).toBeTrue();
    engine.stop();pending.resolve(trackedFist(.4));for(let i=0;i<5;i++)await flush();
    expect(engine.getStatus()).toBe('off');expect(engine.isDataRecovering()).toBeFalse();expect(engine.getSnapshot().handsDetected).toBe(0);
    expect(engine.getSnapshot().move).toBe(MoveType.NONE);expect(closes).toBe(1);expect(capture.video.stopped).toBe(1);expect(intervals.size).toBe(0);
  }finally{
    HandWorkerClient.create=originalCreate;
    if(canvasDesc)Object.defineProperty(globalThis,'OffscreenCanvas',canvasDesc);else Reflect.deleteProperty(globalThis,'OffscreenCanvas');
    if(bitmapDesc)Object.defineProperty(globalThis,'createImageBitmap',bitmapDesc);else Reflect.deleteProperty(globalThis,'createImageBitmap');
  }
});

test('close guard no longer masks either fist strike through the real gesture/provider/input hub chain',async()=>{
  engine.dispose();
  let provider:WebcamHandProvider;
  engine=new GestureEngine((move,edge)=>provider?.pushGestureEdge(move,edge),()=>{});
  provider=new WebcamHandProvider(engine);
  const hub=new InputHub();hub.register(provider);
  engine.setSpecialAvailability(()=>false);
  await engine.start(fakeStream().stream);
  const frame=(reading:any,dt=50)=>{clock+=dt;(engine as any).applyReading(reading,clock);return hub.poll(0,clock);};
  const pair=(l:number,r:number)=>joinHands(trackedFist(l,0,'Right'),trackedFist(r,0,'Left'));
  for(let i=0;i<8;i++)frame(pair(.40,.58));
  expect(hub.getLastState().strongGuardHeld).toBeTrue();
  const left=frame(pair(.45,.58));
  expect(engine.getSnapshot().move).toBe(MoveType.LEFT_PUNCH);
  expect(left.actions.filter(a=>a.pressed).map(a=>a.action)).toEqual([MoveType.LEFT_PUNCH]);
  expect(left.strongGuardHeld).toBeFalse();
  expect(hub.poll(0,clock).actions).toEqual([]);
  for(let i=0;i<8;i++)frame(pair(.40,.58));
  const right=frame(pair(.40,.53));
  expect(right.actions.filter(a=>a.pressed).map(a=>a.action)).toEqual([MoveType.RIGHT_PUNCH]);
  expect(right.strongGuardHeld).toBeFalse();
  hub.dispose();
});

test('forward closed-fist expansion produces a punch edge even without lateral movement',async()=>{
  engine.dispose();let provider:WebcamHandProvider;
  engine=new GestureEngine((move,edge)=>provider?.pushGestureEdge(move,edge),()=>{});
  provider=new WebcamHandProvider(engine);const hub=new InputHub();hub.register(provider);
  await engine.start(fakeStream().stream);
  const frame=(scale:number,dt=60)=>{const sample=trackedFist(.40,0,'Right');const lm=sample.landmarks[0];
    for(const point of lm)point.y=.65+(point.y-.65)*scale;
    clock+=dt;(engine as any).applyReading(sample,clock);return hub.poll(0,clock);};
  clock+=1000;
  expect(frame(1).actions).toEqual([]);
  expect(frame(1).actions).toEqual([]);
  const thrust=frame(1.10);
  expect(engine.getSnapshot().leftPose).toBe('fist');
  expect(thrust.actions.filter(a=>a.pressed).map(a=>a.action)).toEqual([MoveType.LEFT_PUNCH]);
  expect(hub.poll(0,clock).actions).toEqual([]);
  hub.dispose();
});

test('high fists still allow a jab; deliberate special hold triggers once per pose',async()=>{
  engine.dispose();
  let provider:WebcamHandProvider;
  engine=new GestureEngine((move,edge)=>provider?.pushGestureEdge(move,edge),()=>{});
  provider=new WebcamHandProvider(engine);
  const hub=new InputHub();hub.register(provider);
  await engine.start(fakeStream().stream);
  const high=(l:number,r:number)=>{
    const pair=joinHands(trackedFist(l,0,'Right'),trackedFist(r,0,'Left'));
    pair.landmarks.forEach(lm=>lm.forEach(p=>p.y-=.25));
    return pair;
  };
  const frame=(reading:any,dt=50)=>{clock+=dt;(engine as any).applyReading(reading,clock);return hub.poll(0,clock).actions.filter(a=>a.pressed).map(a=>a.action);};
  // Establish a track and then jab while hands are above mid-frame. The
  // previous special priority would steal this input and consume cooldown.
  frame(high(.30,.65),300);frame(high(.30,.65));
  expect(frame(high(.35,.65))).toContain(MoveType.LEFT_PUNCH);
  const moves:MoveType[]=[];
  for(let i=0;i<30;i++) moves.push(...frame(high(.35,.65)));
  expect(moves.filter(m=>m===MoveType.SPECIAL)).toEqual([MoveType.SPECIAL]);
  frame(joinHands(openHand(.35,'Right'),openHand(.65,'Left')));
  const repeat:MoveType[]=[];
  for(let i=0;i<15;i++) repeat.push(...frame(high(.35,.65)));
  expect(repeat.filter(m=>m===MoveType.SPECIAL)).toEqual([MoveType.SPECIAL]);
  hub.dispose();
});

test('one minute of timely empty camera frames is ordinary loss, never stalled tracking',async()=>{
  const capture=fakeStream();await engine.start(capture.stream);
  detector.detectForVideo=()=>({landmarks:[],handedness:[]});
  const e=engine as any;
  for(let i=0;i<600;i++){clock+=100;video.currentTime=i+1;e.processFrame();
    expect(engine.getStatus()).toBe('active');expect(engine.isDataRecovering()).toBeFalse();
    expect(engine.getSnapshot().handsDetected).toBe(0);expect(engine.getSnapshot().move).toBe(MoveType.NONE);
  }
  detector.detectForVideo=()=>trackedFist(.30);
  clock+=100;video.currentTime=601;e.processFrame();
  expect(engine.getSnapshot().handsDetected).toBe(1);expect(engine.getSnapshot().move).toBe(MoveType.NONE);
  detector.detectForVideo=()=>trackedFist(.40);
  clock+=100;video.currentTime=602;e.processFrame();
  expect(engine.getSnapshot().move).toBe(MoveType.LEFT_PUNCH);
  expect(capture.video.stopped).toBe(0);
});

test('local timing exposes slow raw hand detections without accepting a stale input', async()=>{
 await engine.start(fakeStream().stream);
 const e=engine as any;
 clock+=500; e.applyReading(joinHands(trackedFist(.3),trackedFist(.7,0,'Left')),clock-500);
 const t=engine.getTiming();
 expect(t.rawHands).toBe(2);expect(t.processingMs).toBe(500);expect(t.pressureMs).toBeGreaterThanOrEqual(500);
 expect(engine.getSnapshot().handsDetected).toBe(0);expect(engine.getSnapshot().move).toBe(MoveType.NONE);
});

test('explicit software-renderer CPU-first camera starts at light whole-frame resolution',async()=>{
  engine.dispose();engine=new GestureEngine(()=>{},()=>{},undefined,undefined,true);
  await engine.start(fakeStream().stream);
  expect(engine.getTiming().edge).toBe(320);
  expect(engine.getTiming().processingMs).toBe(0);
});

test('overlapping capture expiry does not discard valid consecutive jab history',async()=>{
  await engine.start(fakeStream().stream);
  const e=engine as any;
  clock+=1000;
  const first=clock;
  e.applyReading(trackedFist(.27),first);
  expect(engine.getSnapshot().move).toBe(MoveType.NONE);
  // The old sample may no longer drive held controls, but the newer
  // captured frame was taken just 320ms later and is itself timely.
  clock=first+401;
  e.workerFrame={};
  e.processFrame();
  expect(engine.getSnapshot().handsDetected).toBe(0);
  expect(engine.isDataRecovering()).toBeTrue();
  clock=first+430;
  e.applyReading(trackedFist(.51),first+320);
  e.workerFrame=null;
  expect(engine.isDataRecovering()).toBeFalse();
  expect(engine.getSnapshot().move).toBe(MoveType.LEFT_PUNCH);
});
test('actually stale result clears velocity; first fresh hand cannot fabricate an attack',async()=>{
  await engine.start(fakeStream().stream);
  const e=engine as any;clock+=1000;
  e.applyReading(trackedFist(.27),clock);
  clock+=500;e.applyReading(trackedFist(.51),clock-450);
  expect(engine.getSnapshot().handsDetected).toBe(0);
  clock+=40;e.applyReading(trackedFist(.65),clock);
  expect(engine.getSnapshot().move).toBe(MoveType.NONE);
  expect(engine.isDataRecovering()).toBeFalse();
  clock+=100;e.applyReading(trackedFist(.76),clock);
  expect(engine.getSnapshot().move).toBe(MoveType.LEFT_PUNCH);
});

test('separating guarded hands immediately restores steering instead of retaining slow guard',async()=>{
  engine.dispose();let provider:WebcamHandProvider;
  engine=new GestureEngine((move,edge)=>provider?.pushGestureEdge(move,edge),()=>{});
  provider=new WebcamHandProvider(engine);const hub=new InputHub();hub.register(provider);
  await engine.start(fakeStream().stream);
  clock+=1000;
  (engine as any).applyReading(joinHands(openHand(.47,'Right'),openHand(.55,'Left')),clock);
  expect(hub.poll(0,clock).strongGuardHeld).toBeTrue();
  clock+=50;
  (engine as any).applyReading(joinHands(openHand(.55,'Right'),openHand(.88,'Left',true)),clock);
  const input=hub.poll(0,clock);
  expect(input.strongGuardHeld).toBeFalse();expect(input.guardHeld).toBeFalse();expect(input.moveX).toBeGreaterThan(.1);
  hub.dispose();
});

function vSign(x:number,label='Right') {
  const sample = trackedFist(x,0,label);
  for(const i of [8,12]) sample.landmarks[0][i].y=.46;
  return sample;
}

test('one-hand V-sign emits one kick edge through the provider and hub, then rearms on release',async()=>{
  engine.dispose();let provider:WebcamHandProvider;
  engine=new GestureEngine((move,edge)=>provider?.pushGestureEdge(move,edge),()=>{});
  provider=new WebcamHandProvider(engine);const hub=new InputHub();hub.register(provider);
  await engine.start(fakeStream().stream);
  const frame=(reading:any,step=50)=>{clock+=step;(engine as any).applyReading(reading,clock);return hub.poll(0,clock);};
  clock+=1000;
  const edges:MoveType[]=[];
  for(let i=0;i<4;i++) edges.push(...frame(vSign(.3)).actions.filter(a=>a.pressed).map(a=>a.action));
  expect(edges).toEqual([]);
  for(let i=0;i<15;i++){
    const f=frame(vSign(.3));
    edges.push(...f.actions.filter(a=>a.pressed).map(a=>a.action));
    expect(f.moveX).toBe(0);expect(f.moveZ).toBe(0);
    expect(f.strongGuardHeld).toBeFalse();expect(f.guardHeld).toBeFalse();
  }
  expect(edges).toEqual([MoveType.HEAVY_STRIKE]);
  expect(hub.poll(0,clock).actions).toEqual([]);
  // Expiry while a new capture is in flight cannot itself rearm the action.
  clock+=250;(engine as any).waitForFreshData(clock,true);
  expect(hub.poll(0,clock).actions).toEqual([]);
  for(let i=0;i<8;i++)edges.push(...frame(vSign(.3),100).actions.filter(a=>a.pressed).map(a=>a.action));
  expect(edges).toEqual([MoveType.HEAVY_STRIKE]);
  // A genuinely stale frame cannot release the latch either.
  clock+=500;(engine as any).applyReading(vSign(.3),clock-450);
  for(let i=0;i<8;i++)edges.push(...frame(vSign(.3),100).actions.filter(a=>a.pressed).map(a=>a.action));
  expect(edges).toEqual([MoveType.HEAVY_STRIKE]);
  frame(openHand(.3,'Right'));
  const repeat:MoveType[]=[];
  for(let i=0;i<12;i++)repeat.push(...frame(vSign(.3),100).actions.filter(a=>a.pressed).map(a=>a.action));
  expect(repeat.filter(m=>m===MoveType.HEAVY_STRIKE)).toEqual([MoveType.HEAVY_STRIKE]);
  hub.dispose();
});

test('low fists and a brief or stale V-sign do not kick; either anatomical side can hold the sign',async()=>{
  await engine.start(fakeStream().stream);const e=engine as any;
  const low=joinHands(trackedFist(.30,0,'Right'),trackedFist(.70,0,'Left'));
  low.landmarks.forEach(lm=>lm.forEach(p=>p.y+=.11));
  clock+=1000;
  for(let i=0;i<20;i++){clock+=100;e.applyReading(low,clock);expect(engine.getSnapshot().move).not.toBe(MoveType.HEAVY_STRIKE);}
  for(let i=0;i<2;i++){clock+=50;e.applyReading(vSign(.7,'Left'),clock);expect(engine.getSnapshot().move).not.toBe(MoveType.HEAVY_STRIKE);}
  clock+=500;e.applyReading(vSign(.7,'Left'),clock-450);expect(engine.getSnapshot().move).toBe(MoveType.NONE);
  clock+=50;e.applyReading(vSign(.7,'Left'),clock);expect(engine.getSnapshot().move).toBe(MoveType.NONE);
  const moves:MoveType[]=[];
  for(let i=0;i<12;i++){clock+=50;e.applyReading(vSign(.7,'Left'),clock);moves.push(engine.getSnapshot().move);}
  expect(moves.filter(m=>m===MoveType.HEAVY_STRIKE)).toEqual([MoveType.HEAVY_STRIKE]);
});

test('recent local timing distinguishes actual detections from usable timely hand input',async()=>{
  await engine.start(fakeStream().stream);const e=engine as any;
  clock+=200;e.applyReading(trackedFist(.3),clock);
  clock+=200;e.applyReading(trackedFist(.3),clock-100);
  clock+=500;e.applyReading(trackedFist(.3),clock-450);
  clock+=100;e.applyReading({landmarks:[],handedness:[]},clock);
  expect(engine.getRecentReadingTiming(clock)).toMatchObject({samples:4,raw:3,timely:3,accepted:2,medianAgeMs:100});
  expect(engine.getRecentReadingTiming(clock+3000)).toMatchObject({samples:0,raw:0,accepted:0,medianAgeMs:null});
});

test('practice requires a real fresh detector observation; an empty timely frame qualifies',async()=>{
  await engine.start(fakeStream().stream);
  const e=engine as any;
  expect(engine.hasFreshObservation()).toBeFalse();
  clock+=500;
  e.applyReading({landmarks:[],handedness:[]},clock-500);
  expect(engine.hasFreshObservation()).toBeFalse();
  clock+=50;
  e.applyReading({landmarks:[],handedness:[]},clock-20);
  expect(engine.hasFreshObservation()).toBeTrue();
  expect(engine.getSnapshot().handsDetected).toBe(0);
  clock+=401;
  expect(engine.hasFreshObservation()).toBeFalse();
});
test('render pressure includes the age of an unfinished inference before its first reply',async()=>{
  await engine.start(fakeStream().stream);
  const e=engine as any;
  e.workerFrame={capturedAt:clock};
  clock+=275;
  expect(engine.getTiming().pressureMs).toBeGreaterThanOrEqual(275);
  e.workerFrame=null;
  expect(engine.getTiming().pressureMs).toBe(0);
});

test('two fists at chest-height charge only when Chi is ready, even with sparse but fresh samples',async()=>{
 let ready=false;
 engine.setSpecialAvailability(()=>ready);
 await engine.start(fakeStream().stream);
 const pair=joinHands(trackedFist(.30,0,'Right'),trackedFist(.68,0,'Left'));
 const e=engine as any;
 clock+=1000;
 const moves:MoveType[]=[];
 const frame=()=>{clock+=180;e.applyReading(pair,clock);moves.push(engine.getSnapshot().move);};
 for(let i=0;i<5;i++)frame();
 expect(moves).not.toContain(MoveType.SPECIAL);
 ready=true;
 for(let i=0;i<5;i++)frame();
 expect(moves.filter(m=>m===MoveType.SPECIAL)).toHaveLength(1);
 for(let i=0;i<5;i++)frame();
 expect(moves.filter(m=>m===MoveType.SPECIAL)).toHaveLength(1);
});
test('close chest fists cast once with fresh sparse observations, but actual crossed guard and low Chi never cast',async()=>{
 engine.dispose();
 let provider:WebcamHandProvider, ready=false;
 engine=new GestureEngine((move,edge)=>provider?.pushGestureEdge(move,edge),()=>{});
 engine.setSpecialAvailability(()=>ready);
 provider=new WebcamHandProvider(engine);const hub=new InputHub();hub.register(provider);
 await engine.start(fakeStream().stream);
 const e=engine as any;clock+=1000;
 const chest=(crossed=false, jitter=0)=>{
   const pair=joinHands(trackedFist(crossed?.56:.43,0,'Right'),trackedFist(crossed?.43:.56,0,'Left'));
   pair.landmarks.forEach(lm=>lm.forEach(p=>{p.y+=.125+jitter;}));return pair;
 };
 const frame=(sample:any,dt=160)=>{
   clock+=dt;e.applyReading(sample,clock);return hub.poll(0,clock);
 };
 let events:MoveType[]=[];
 for(let i=0;i<5;i++){
  const result=frame(chest());
  expect(result.strongGuardHeld).toBeTrue();
  events.push(...result.actions.filter(a=>a.pressed).map(a=>a.action));
 }
 expect(events).not.toContain(MoveType.SPECIAL);
 ready=true;
 events=[];
 for(let i=0;i<8;i++)events.push(...frame(chest(false,(i%2)*.002),180).actions.filter(a=>a.pressed).map(a=>a.action));
 expect(events.filter(a=>a===MoveType.SPECIAL)).toEqual([MoveType.SPECIAL]);
 expect(hub.poll(0,clock).actions).toEqual([]);
 // A missing frame cannot be mistaken for release; still holding the
 // same fists after recovery does not send a second special.
 frame({landmarks:[],handedness:[]});
 for(let i=0;i<6;i++)events.push(...frame(chest(),180).actions.filter(a=>a.pressed).map(a=>a.action));
 expect(events.filter(a=>a===MoveType.SPECIAL)).toHaveLength(1);
 frame(joinHands(openHand(.43,'Right'),openHand(.56,'Left')));
 for(let i=0;i<8;i++)events.push(...frame(chest(),180).actions.filter(a=>a.pressed).map(a=>a.action));
 expect(events.filter(a=>a===MoveType.SPECIAL)).toHaveLength(2);
 // Reset identity so this branch explicitly tests true crossed anatomical
 // wrists rather than a detector label flip on an existing hand track.
 frame({landmarks:[],handedness:[]}); clock+=450;
 events=[];
 for(let i=0;i<8;i++){
  const result=frame(chest(true),180);
  if(i>=2)expect(result.strongGuardHeld).toBeTrue();
  events.push(...result.actions.filter(a=>a.pressed).map(a=>a.action));
 }
 expect(events).not.toContain(MoveType.SPECIAL);
 hub.dispose();
});

test('350ms consecutive fresh chest-fist observations can cast, but a stale or isolated observation never completes hold',async()=>{
 await engine.start(fakeStream().stream);const e=engine as any;
 const pair=joinHands(trackedFist(.40,0,'Right'),trackedFist(.57,0,'Left'));
 pair.landmarks.forEach(lm=>lm.forEach(p=>p.y+=.10));
 clock+=1000;
 e.applyReading(pair,clock);
 expect(engine.getSnapshot().move).not.toBe(MoveType.SPECIAL);
 clock+=500;e.applyReading(pair,clock-450);
 expect(engine.getSnapshot().move).toBe(MoveType.NONE);
 clock+=50;e.applyReading(pair,clock);
 expect(engine.getSnapshot().move).not.toBe(MoveType.SPECIAL);
 clock+=350;e.applyReading(pair,clock);
 expect(engine.getSnapshot().move).toBe(MoveType.SPECIAL);
 clock+=350;e.applyReading(pair,clock);
 expect(engine.getSnapshot().move).not.toBe(MoveType.SPECIAL);
});

test('a genuine 12 percent apparent fist growth can register at a sparse 300ms cadence without fake stationary punches',async()=>{
 await engine.start(fakeStream().stream);
 const e=engine as any;clock+=1000;
 const fist=(scale:number)=>{
  const sample=trackedFist(.4,0,'Right');
  for(const p of sample.landmarks[0]){p.y=.65+(p.y-.65)*scale;}
  return sample;
 };
 e.applyReading(fist(1),clock);
 clock+=300;e.applyReading(fist(1),clock);expect(engine.getSnapshot().move).toBe(MoveType.NONE);
 clock+=300;e.applyReading(fist(1.12),clock);expect(engine.getSnapshot().move).toBe(MoveType.LEFT_PUNCH);
 clock+=300;e.applyReading(fist(1.12),clock);expect(engine.getSnapshot().move).toBe(MoveType.NONE);
});

test('direct video mode retains old no-bitmap capture, camera freshness, and true fingertip feedback',async()=>{
 engine.dispose();
 const tipFrames:any[]=[];
 engine=new GestureEngine(()=>{},()=>{},(left,right)=>tipFrames.push([left,right]),undefined,false,true);
 const {HandWorkerClient}=await import('../src/input/handWorkerClient.ts');const originalCreate=HandWorkerClient.create;
 const canvasDesc=Object.getOwnPropertyDescriptor(globalThis,'OffscreenCanvas'),bitmapDesc=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
 Object.defineProperty(globalThis,'OffscreenCanvas',{configurable:true,value:class{}});
 Object.defineProperty(globalThis,'createImageBitmap',{configurable:true,value:()=>{throw Error('direct capture must not resize/transfer bitmap');}});
 let workers=0;HandWorkerClient.create=()=>{workers++;throw Error('direct route should not create worker');};
 try{
   await engine.start(fakeStream().stream);expect(engine.getStatus()).toBe('active');expect(workers).toBe(0);
   const sample=trackedFist(.4,0,'Right');
   detector.detectForVideo=(input:any)=>{expect(input).toBe(video);return sample;};
   clock+=500;video.currentTime=1;(engine as any).processFrame();
   expect(tipFrames.at(-1)[0]).toHaveLength(5);
   expect(tipFrames.at(-1)[0][0].x).toBeCloseTo(1-sample.landmarks[0][4].x);
   engine.stop();expect(tipFrames.at(-1)).toEqual([null,null]);
 }finally{
   HandWorkerClient.create=originalCreate;
   if(canvasDesc)Object.defineProperty(globalThis,'OffscreenCanvas',canvasDesc);else Reflect.deleteProperty(globalThis,'OffscreenCanvas');
   if(bitmapDesc)Object.defineProperty(globalThis,'createImageBitmap',bitmapDesc);else Reflect.deleteProperty(globalThis,'createImageBitmap');
 }
});

test('two closed fists or a V-sign never steer the fighter out of hit range, open palms still steer',async()=>{
 await engine.start(fakeStream().stream);
 const e=engine as any;
 clock+=1000;
 for(let i=0;i<5;i++){
  clock+=50;e.applyReading(joinHands(trackedFist(.55,0,'Right'),trackedFist(.86,0,'Left')),clock);
 }
 expect(engine.getSnapshot().moveX).toBe(0);expect(engine.getSnapshot().moveZ).toBe(0);
 clock+=50;e.applyReading(joinHands(vSign(.55,'Right'),openHand(.86,'Left')),clock);
 expect(engine.getSnapshot().moveX).toBe(0);expect(engine.getSnapshot().moveZ).toBe(0);
 for(let i=0;i<5;i++){clock+=50;e.applyReading(joinHands(openHand(.55,'Right'),openHand(.86,'Left')),clock);}
 expect(engine.getSnapshot().moveX).toBeGreaterThan(.1);
});

test('a fresh action consumed via the hub at detector arrival survives a later stale frame without duplicate attack',async()=>{
 engine.dispose();let provider:WebcamHandProvider;const hub=new InputHub(),delivered:MoveType[]=[];
 engine=new GestureEngine((move,edge)=>{
   provider.pushGestureEdge(move,edge);
   if(edge)delivered.push(...hub.poll(0,clock).actions.filter(a=>a.pressed).map(a=>a.action));
 },()=>{});
 provider=new WebcamHandProvider(engine);hub.register(provider);
 await engine.start(fakeStream().stream);
 clock+=1000;(engine as any).applyReading(trackedFist(.3),clock);
 clock+=250;(engine as any).applyReading(trackedFist(.57),clock);
 expect(delivered).toEqual([MoveType.LEFT_PUNCH]);
 clock+=500;expect(hub.poll(0,clock).actions).toEqual([]);
 hub.dispose();
});
