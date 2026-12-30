import {createBrowserRigCamera} from './camera-bridge.ts';
declare global {interface Window {palmstrikeRigReady?:boolean;palmstrikeRigAction?:(packet:string)=>void;}}
const panel=document.createElement('div');
panel.style.cssText='position:fixed;z-index:100;right:12px;bottom:12px;display:flex;gap:8px;align-items:center;color:#fff;font:14px system-ui;background:#101822dd;padding:8px 10px;border-radius:9px';
const label=document.createElement('span');label.textContent='Camera off';
const button=document.createElement('button');button.textContent='Enable camera';button.disabled=true;
button.style.cssText='border:0;border-radius:6px;background:#27657c;color:#fff;padding:8px 12px;font:inherit';
const quality=document.createElement('select');
quality.setAttribute('aria-label','Graphics quality');
quality.title='Graphics quality';
quality.style.cssText='max-width:108px;background:#202f3d;color:white;border:1px solid #556575;border-radius:6px;padding:6px;font:inherit';
for(const mode of ['Auto','Smooth','Cinematic']){const option=document.createElement('option');option.value=mode;option.textContent=mode;quality.append(option)}
quality.disabled=true;
quality.addEventListener('change',()=>{(window as any).palmstrikeRigQuality?.(quality.value)}); 
panel.append(label,quality,button);document.body.append(panel);
const camera=createBrowserRigCamera(packet=>((window as any).palmstrikeRigRouteCamera||window.palmstrikeRigAction)?.(packet),(status,msg)=>{
 if(label.textContent!==msg)label.textContent=msg;
 const caption=status==='active'?'Stop camera':'Enable camera';
 if(button.textContent!==caption)button.textContent=caption;
 button.disabled=false;
});
(window as any).palmstrikeRigCameraReady=()=>camera.getStatus()==='active'&&Number.isFinite(camera.getSnapshot().timestamp)&&performance.now()-camera.getSnapshot().timestamp<=350;
const ready=setInterval(()=>{if(window.palmstrikeRigReady&&window.palmstrikeRigAction){clearInterval(ready);button.disabled=false;quality.disabled=false;quality.value=(window as any).palmstrikeRigQualityName||"Auto"}},100);
button.addEventListener('click',async()=>{
 if(camera.getStatus()==='active'){camera.stop();return}
 button.disabled=true;
 await camera.start();
 button.disabled=false;
});
const qualityStatus=setInterval(()=>{
 const level=(window as any).palmstrikeRigQualityLevel;
 if(level&&quality.options[0].textContent!=='Auto · '+level)quality.options[0].textContent='Auto · '+level;
},650);
window.addEventListener('pagehide',()=>{clearInterval(ready);clearInterval(qualityStatus);camera.dispose()},{once:true});
