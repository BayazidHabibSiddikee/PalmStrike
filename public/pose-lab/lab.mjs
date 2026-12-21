import { Tracker, project } from './pose.mjs';

const get=id=>document.getElementById(id);
const video=document.querySelector('video');
const canvas=document.querySelector('canvas');
const ctx=canvas.getContext('2d',{willReadFrequently:true});
let generation=0, pending, url, report;

function stop(message='Stopped') {
  generation++;
  if (pending!=null) video.cancelVideoFrameCallback(pending);
  pending=null;
  video.pause();
  video.srcObject?.getTracks().forEach(track=>track.stop());
  video.srcObject=null;
  video.removeAttribute('src');
  video.load();
  if (url) URL.revokeObjectURL(url);
  url=null;
  get('settings').disabled=false;
  get('status').textContent=message;
  ctx.clearRect(0,0,canvas.width,canvas.height);
}

async function run(file) {
  stop('Opening source…');
  const id=generation;
  get('save').disabled=true;
  get('settings').disabled=true;
  get('stats').textContent='';
  const tracker=new Tracker();
  let hits=0, skipped=0, previous;
  report=null;
  function frame(now,meta) {
    if (id!==generation) return;
    const w=video.videoWidth,h=video.videoHeight;
    if (!report) {
      canvas.width=w; canvas.height=h;
      const defaults={fx:w,fy:w,cx:w/2,cy:h/2,k1:0,k2:0};
      const camera={};
      let estimated=false;
      for (const [key,value] of Object.entries(defaults)) {
        if (!get(key).value && !key.startsWith('k')) estimated=true;
        camera[key]=get(key).value==='' ? value : get(key).valueAsNumber;
      }
      const side=get('side').valueAsNumber;
      if (!(side>0 && camera.fx>0 && camera.fy>0)) return stop('Check focal lengths and side length.');
      report={w,h,camera,estimated,side,frames:[]};
      get('save').disabled=false;
    }
    if (report.w!==w || report.h!==h) return stop('Resolution changed. Check calibration and restart.');
    const {camera,side,frames,estimated}=report;
    const ms=meta.mediaTime*1000;
    if (previous!=null) skipped+=Math.max(0,meta.presentedFrames-previous-1);
    previous=meta.presentedFrames;
    ctx.drawImage(video,0,0,w,h);
    const start=performance.now();
    const pose=tracker.update(ctx.getImageData(0,0,w,h),ms,camera,side);
    frames.push({ms,pose,processingMs:performance.now()-start,skipped});
    if (pose) {
      hits++;
      const origin=project(pose,[0,0,0],camera);
      for (const [i,color] of ['#fe5544','#1bef80','#55aaff'].entries()) {
        const axis=[0,0,0];
        axis[i]=side*0.45;
        const end=project(pose,axis,camera);
        if (!end) continue;
        ctx.beginPath(); ctx.strokeStyle=color; ctx.lineWidth=3;
        ctx.moveTo(...origin); ctx.lineTo(...end); ctx.stroke();
      }
    }
    get('status').textContent=w+' × '+h+' · '+(estimated?'Estimated intrinsics':'Entered intrinsics')+' · '+(pose?'Tracking':'Target lost');
    get('stats').textContent=hits+'/'+frames.length+' tracked · '+skipped+' missed presentation callbacks'+
      (pose?'\nXYZ mm  '+pose.t.map(x=>x.toFixed(1)).join('  ')+'\nRaw reprojection RMS  '+pose.rawRmsPx.toFixed(2)+' px':'');
    if (frames.length>=18000) return stop('Sample limit reached. Export to keep results.');
    pending=video.requestVideoFrameCallback(frame);
  }
  try {
    if (!video.requestVideoFrameCallback) return stop('This browser lacks video frame callbacks.');
    if (file) video.src=url=URL.createObjectURL(file);
    else {
      const stream=await navigator.mediaDevices.getUserMedia({video:true,audio:false});
      if (id!==generation) return stream.getTracks().forEach(track=>track.stop());
      video.srcObject=stream;
      stream.getVideoTracks()[0].onended=()=>{if (id===generation) stop('Camera disconnected');};
    }
    pending=video.requestVideoFrameCallback(frame);
    await video.play();
  } catch (error) {
    if (id===generation) stop(error.message);
  }
}

video.onended=()=>{if (video.ended) stop('Replay complete');};
get('start').onclick=()=>run();
get('stop').onclick=()=>stop();
get('clip').onchange=e=>{
  const file=e.target.files[0];
  e.target.value='';
  if (file) run(file);
};
get('save').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report)],{type:'application/json'}));
  a.download='palmstrike-poses.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
window.addEventListener('pagehide',()=>stop());
