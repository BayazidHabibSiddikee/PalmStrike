import { MarkerDetector } from './input/weaponMarker.ts';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video=el<HTMLVideoElement>('video'), canvas=el<HTMLCanvasElement>('view');
const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
const status=el<HTMLElement>('status'), display=el<HTMLElement>('metrics');
const record=el<HTMLButtonElement>('record'), endRecord=el<HTMLButtonElement>('end-record');
const download=el<HTMLAnchorElement>('download'), file=el<HTMLInputElement>('file');
const detector=new MarkerDetector(320,240);
let stream:MediaStream | undefined, recorder:MediaRecorder | undefined, sourceUrl:string | undefined, downloadUrl:string | undefined;
let animation=0, generation=0, lastTime=-1, frames=0, losses=0, visible=false, started=0, processing=0, maxProcessing=0;

function stop():void {
  generation++;
  cancelAnimationFrame(animation);
  if(recorder && recorder.state!=='inactive') recorder.stop();
  stream?.getTracks().forEach(track=>track.stop()); stream=undefined;
  video.pause(); video.srcObject=null; video.removeAttribute('src'); video.load();
  if(sourceUrl) URL.revokeObjectURL(sourceUrl); sourceUrl=undefined;
  record.disabled=true; endRecord.disabled=true;
}
function reset():void { lastTime=-1; frames=0; losses=0; visible=false; processing=0; maxProcessing=0; started=performance.now(); }
function metrics() { return {frames, elapsedSeconds:(performance.now()-started)/1000, processedFps:frames/Math.max(0.001,(performance.now()-started)/1000), trackingLosses:losses, meanDetectorMs:processing/Math.max(1,frames), maxDetectorMs:maxProcessing, detector:detector.metrics}; }
function tick():void {
  if(video.readyState>=2 && video.currentTime!==lastTime) {
    lastTime=video.currentTime; ctx.drawImage(video,0,0,320,240);
    const points=detector.detectAll(ctx.getImageData(0,0,320,240).data,2);
    const ms=detector.metrics.durationMs; processing+=ms; maxProcessing=Math.max(maxProcessing,ms); frames++;
    if(visible && !points.length) losses++; visible=points.length>0;
    for(const p of points) {
      const x=(1-p.x)*320,y=p.y*240,r=p.radius*320;
      ctx.strokeStyle='#00ffb3';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(x,y,r,(p.radiusY??p.radius)*240,0,0,2*Math.PI);ctx.stroke();
      ctx.fillStyle='#fff';ctx.font='12px sans-serif';ctx.fillText(`${p.weaponId??'ring'} ${(p.confidence??0).toFixed(2)}`,x-r,y-r-4);
    }
    display.textContent=JSON.stringify(metrics(),null,2);
  }
  animation=requestAnimationFrame(tick);
}
async function play():Promise<void> { reset(); await video.play(); status.textContent='Processing frames locally.'; animation=requestAnimationFrame(tick); }
el<HTMLButtonElement>('camera').onclick=async()=>{
  stop(); const request=generation; status.textContent='Requesting camera access…';
  try { const acquired=await navigator.mediaDevices.getUserMedia({video:true,audio:false});if(request!==generation){acquired.getTracks().forEach(track=>track.stop());return;} stream=acquired;video.srcObject=stream;await play();if(request===generation)record.disabled=typeof MediaRecorder==='undefined'; }
  catch(e) { if(request===generation){stop();status.textContent=`Camera unavailable: ${e instanceof Error?e.message:String(e)}`;} }
};
el<HTMLButtonElement>('stop').onclick=()=>{ stop();status.textContent='Stopped.'; };
file.onchange=async()=>{ const selected=file.files?.[0];if(!selected)return;stop();sourceUrl=URL.createObjectURL(selected);video.src=sourceUrl;video.loop=false;try{await play();}catch(e){status.textContent=`Cannot play video: ${String(e)}`;} };
video.addEventListener('ended',()=>{cancelAnimationFrame(animation);status.textContent='Replay finished.';});
record.onclick=()=>{
  if(!stream || typeof MediaRecorder==='undefined') return;
  try {
    const chunks:Blob[]=[]; const current=new MediaRecorder(stream); recorder=current;
    current.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    current.onstop=()=>{if(downloadUrl)URL.revokeObjectURL(downloadUrl);downloadUrl=URL.createObjectURL(new Blob(chunks,{type:current.mimeType||'video/webm'}));download.href=downloadUrl;download.download='palmstrike-camera.webm';download.textContent='Save recording';download.hidden=false;if(recorder===current){record.disabled=!stream;endRecord.disabled=true;}};
    current.start();record.disabled=true;endRecord.disabled=false;status.textContent='Recording locally. Stop recording to save.';
  } catch(e) {status.textContent=`Recording unavailable: ${String(e)}`;}
};
endRecord.onclick=()=>{if(recorder?.state==='recording')recorder.stop();};
el<HTMLButtonElement>('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(metrics(),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='palmstrike-camera-metrics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
window.addEventListener('pagehide',()=>{stop();if(downloadUrl)URL.revokeObjectURL(downloadUrl);});
