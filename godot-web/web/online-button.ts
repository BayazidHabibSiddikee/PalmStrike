import {createAnonymousRoom} from './anonymous-room.mjs';
const win=window as any;
const panel=document.createElement('div');
panel.style.cssText='position:fixed;z-index:101;right:12px;top:12px;background:#101822dd;padding:8px;border-radius:8px;color:white;font:14px system-ui;display:flex;gap:8px;align-items:center';
const status=document.createElement('span');status.textContent='Practice';
const button=document.createElement('button');button.textContent='Find opponent';button.disabled=true;button.style.cssText='border:0;border-radius:6px;background:#27657c;color:#fff;padding:8px 12px;font:inherit';
panel.append(status,button);document.body.append(panel);
const room=createAnonymousRoom({sendRig:p=>win.palmstrikeRigOnline?.(p),canRenderArena:id=>win.palmstrikeRigArenaReady===id,onStatus:s=>{status.textContent=s;button.textContent=room.active?'Leave':'Find opponent'}});
const ready=setInterval(()=>{if(win.palmstrikeRigReady&&win.palmstrikeRigOnline){clearInterval(ready);button.disabled=false}},100);
button.onclick=async()=>{if(room.active){room.leave();button.textContent='Find opponent'}else{if(!win.palmstrikeRigArenaReady){status.textContent='Loading arena';return}if(!win.palmstrikeRigCameraReady?.()){status.textContent='Enable camera first';return}button.disabled=true;status.textContent='Preparing arenas…';try{if(!win.palmstrikePrepareArenas)throw Error('Map loader unavailable');await win.palmstrikePrepareArenas();room.join();button.textContent='Leave'}catch{status.textContent='Arena download failed. Retry.'}finally{button.disabled=false}}};
win.palmstrikeRigRouteCamera=(p:string)=>{
 if(!room.active||JSON.parse(p).kind==='pose')win.palmstrikeRigAction?.(p);
 if(room.active)room.acceptCamera(p);
};
win.palmstrikeRigIntent=(name:string)=>room.keyboardAction(name);
let keys=new Set<string>();
function movement(e:KeyboardEvent){
 const key=e.code;if(!['KeyW','KeyA','KeyS','KeyD'].includes(key))return;
 if(e.type==='keydown')keys.add(key);else keys.delete(key);
 room.keyboardMove(Number(keys.has('KeyD'))-Number(keys.has('KeyA')),Number(keys.has('KeyW'))-Number(keys.has('KeyS')));
}
window.addEventListener('keydown',movement);window.addEventListener('keyup',movement);
window.addEventListener('blur',()=>{keys.clear();room.keyboardMove(0,0)});
window.addEventListener('pagehide',()=>{clearInterval(ready);room.leave()},{once:true});
