// Browser-only adapter using PalmStrike's existing MediaPipe engine and provider.
// Camera frames remain in the browser; Godot receives only normalized packets.
import {GestureEngine} from './gestureEngine.ts';
import {WebcamHandProvider} from './input/webcamProvider.ts';
import {makeRigBridge} from './rig-input-bridge.mjs';
import {makePoseBridge} from './pose-bridge.mjs';
import {makeMotionBridge} from './motion-bridge.mjs';

export function createBrowserRigCamera(send:(packet:string)=>void,onStatus:(status:string,label:string)=>void=()=>{}) {
 let lastPressureAt=0;
 const actions=makeRigBridge(send), pose=makePoseBridge(send), motion=makeMotionBridge(send);
 let timer:ReturnType<typeof setInterval>|null=null;
 let generation=0;
 const engine=new GestureEngine((move,edge)=>provider.pushGestureEdge(move,edge),onStatus,undefined,undefined,true,true);
 const provider=new WebcamHandProvider(engine);
 engine.setRigObservationListener(pose);
 function stop(){
  generation++;
  if(timer!==null){clearInterval(timer);timer=null}
  provider.clear();
  engine.stop();
  (window as any).palmstrikeRigPressure?.(0);
 }
 async function start(providedStream?:MediaStream){
  stop();
  const gen=generation;
  await engine.start(providedStream);
  if(gen!==generation||engine.getStatus()!=='active')return false;
  timer=setInterval(()=>{
   const snapshot=engine.getSnapshot();
   const frame=provider.poll(0,performance.now());
   actions(frame);
   motion(frame,snapshot.timestamp);
   const now=performance.now();
   if(now-lastPressureAt>=500){
    lastPressureAt=now;
    (window as any).palmstrikeRigPressure?.(engine.getTiming().pressureMs);
   }
  },35);
  return true;
 }
 const hidden=()=>{if(document.hidden)stop()};
 const pagehide=()=>stop();
 document.addEventListener('visibilitychange',hidden);
 window.addEventListener('pagehide',pagehide);
 return {start,stop,getSnapshot:()=>engine.getSnapshot(),getStatus:()=>engine.getStatus(),
  dispose(){stop();document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',pagehide);}};
}
