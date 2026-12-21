import { MarkerDetector, type MarkerWeaponId } from './input/weaponMarker.ts';
import { assignAnatomicalHandSides, type AnatomicalHandSide } from './input/handMapping.ts';
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { validCalibration, type CameraCalibration } from './input/cameraCalibration.ts';
import { estimatePlanarPose, type PlanarPose } from './input/planarPose.ts';
import { loadCameraCalibration, resetCameraCalibration, saveCameraCalibration } from './input/calibrationStore.ts';
import { WorkbenchTiming } from './input/workbenchTiming.ts';
import { SquareMarkerDetector, type SquareMarker } from './input/squareMarker.ts';
import { PoseFilter, type FilteredPose } from './input/poseFilter.ts';
import { projectPoseAxes, type ProjectedPoseAxes } from './input/poseAxes.ts';
import { analyzeCalibrationFrame, CALIBRATION_VIEWS, calibrationCommand, fingerprintDistance, validBoardSettings, type CalibrationFrameQuality } from './input/calibrationWizard.ts';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video=el<HTMLVideoElement>('video'), canvas=el<HTMLCanvasElement>('view');
const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
const status=el<HTMLElement>('status'), display=el<HTMLElement>('metrics');
const record=el<HTMLButtonElement>('record'), endRecord=el<HTMLButtonElement>('end-record');
const download=el<HTMLAnchorElement>('download'), file=el<HTMLInputElement>('file');
const detector=new MarkerDetector(320,240);
const squareDetector=new SquareMarkerDetector(320,240), squareToggle=el<HTMLInputElement>('square-marker');
let squareMarker:SquareMarker | null=null, squarePose:PlanarPose | null=null, lastSquareMs=-Infinity, squareDetectionMs:number | null=null;
const squareIds:MarkerWeaponId[]=['chevalier_sword','soulsucker_sword'];
const squarePoseFilters:Record<MarkerWeaponId,PoseFilter>={chevalier_sword:new PoseFilter(),soulsucker_sword:new PoseFilter()};
let squareObservations:Array<{marker:SquareMarker;pose:PlanarPose | null}>=[];
let smoothedSquarePoses:Partial<Record<MarkerWeaponId,FilteredPose>>={};let smoothedSquarePose:FilteredPose | null=null;
let squareAxes:Partial<Record<MarkerWeaponId,ProjectedPoseAxes>>={};
function resetSquareFilters():void {for(const id of squareIds)squarePoseFilters[id].reset();smoothedSquarePoses={};smoothedSquarePose=null;squareAxes={};}
const handToggle=el<HTMLInputElement>('hands');
const edges: Array<[number,number]> = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
let handModel:HandLandmarker | undefined, handGeneration=0, lastHandMs=-Infinity, handInferenceFrames=0;
let handResult:ReturnType<HandLandmarker['detectForVideo']> | undefined;
let previousHands:Partial<Record<AnatomicalHandSide,number>>={};
let stream:MediaStream | undefined, recorder:MediaRecorder | undefined, sourceUrl:string | undefined, downloadUrl:string | undefined;
let animation=0, videoCallback=0, generation=0, lastTime=-1, frames=0, losses=0, visible=false, processing=0, maxProcessing=0;
let timing=new WorkbenchTiming();
const videoCallbackSupported=typeof video.requestVideoFrameCallback==='function';
let calibration:CameraCalibration | undefined, pose:PlanarPose | null=null, frozen=false;
let activeDeviceId='';
let selected:Array<{x:number;y:number}>=[];
const poseStatus=el<HTMLElement>('pose-status');
const captureButton=el<HTMLButtonElement>('capture-calibration'), captureStatus=el<HTMLElement>('capture-status');
let captureCount=0;
const wizardStart=el<HTMLButtonElement>('wizard-start'), wizardReset=el<HTMLButtonElement>('wizard-reset');
const wizardStep=el<HTMLElement>('wizard-step'), wizardProgress=el<HTMLProgressElement>('wizard-progress');
const wizardCount=el<HTMLElement>('wizard-count'), boardQuality=el<HTMLInputElement>('board-quality');
const qualityOverride=el<HTMLInputElement>('quality-override'), qualityStatus=el<HTMLElement>('quality-status');
const wizardCommand=el<HTMLInputElement>('wizard-command');
let wizardIndex=-1;
let wizardSession='';
let capturedFingerprints:string[]=[];
let latestFrameQuality:CalibrationFrameQuality | undefined;
function updateWizard():void {
  const active=wizardIndex>=0 && wizardIndex<CALIBRATION_VIEWS.length;
  wizardProgress.value=Math.max(0,Math.min(wizardIndex,CALIBRATION_VIEWS.length));
  wizardCount.textContent=`${wizardProgress.value} of ${CALIBRATION_VIEWS.length} views`;
  wizardStep.textContent=active?`View ${wizardIndex+1}: ${CALIBRATION_VIEWS[wizardIndex]}`
    :wizardIndex>=CALIBRATION_VIEWS.length?'Capture guide complete. Review all nine downloaded images, then run the command below.':
      'Start the camera, then enter the measured checkerboard square size and internal corner counts.';
  boardQuality.disabled=!active;
  boardQuality.checked=false;
  qualityOverride.disabled=!active;
  qualityOverride.checked=false;
  captureButton.disabled=!active || !boardQuality.checked;
  wizardReset.disabled=wizardIndex<0;
  if(wizardIndex>=CALIBRATION_VIEWS.length){
    const settings={columns:Number(el<HTMLInputElement>('board-cols').value),rows:Number(el<HTMLInputElement>('board-rows').value),squareMillimetres:Number(el<HTMLInputElement>('board-square-mm').value)};
    try{wizardCommand.value=calibrationCommand(settings,wizardSession);}catch{wizardCommand.value='';}
  }else wizardCommand.value='';
}

function stop():void {
  generation++;
  pauseTiming();
  frozen=false;selected=[];pose=null;calibration=undefined;activeDeviceId='';squareMarker=null;squarePose=null;squareObservations=[];lastSquareMs=-Infinity;squareDetectionMs=null;resetSquareFilters();
  poseStatus.textContent='No calibration loaded for this source.';
  handGeneration++; handModel?.close(); handModel=undefined; handResult=undefined;
  handToggle.checked=false; handToggle.disabled=false; previousHands={};
  cancelAnimationFrame(animation);
  if(recorder && recorder.state!=='inactive') recorder.stop();
  stream?.getTracks().forEach(track=>track.stop()); stream=undefined;
  video.pause(); video.srcObject=null; video.removeAttribute('src'); video.load();
  if(sourceUrl) URL.revokeObjectURL(sourceUrl); sourceUrl=undefined;
  record.disabled=true; endRecord.disabled=true;
  captureButton.disabled=true;captureCount=0;captureStatus.textContent='Start a camera to capture frames.';
  wizardIndex=-1;wizardStart.disabled=true;updateWizard();
}
function reset():void { lastTime=-1; frames=0; losses=0; visible=false; processing=0; maxProcessing=0; timing=new WorkbenchTiming(); lastHandMs=-Infinity; handInferenceFrames=0; handResult=undefined; previousHands={}; }
function pauseTiming():void { timing.pause(performance.now());if(videoCallbackSupported && videoCallback){video.cancelVideoFrameCallback(videoCallback);videoCallback=0;} }
function startTiming():void {
  timing.start(performance.now());
  if(videoCallbackSupported && !videoCallback){
    const observe:VideoFrameRequestCallback=(_now,metadata)=>{videoCallback=0;timing.video(metadata.presentedFrames);videoCallback=video.requestVideoFrameCallback(observe);};
    videoCallback=video.requestVideoFrameCallback(observe);
  }
}
function metrics() { const rate=timing.snapshot(performance.now(),frames);return {frames,...rate,videoCallbackSupported,
  observedVideoFps:videoCallbackSupported?rate.observedVideoFps:null,missedVideoCallbacks:videoCallbackSupported?rate.missedVideoCallbacks:null,
  trackingLosses:losses, handModelReady:!!handModel, handInferenceFrames, handsDetected:handResult?.landmarks.length??0, meanDetectorMs:processing/Math.max(1,frames), maxDetectorMs:maxProcessing, detector:detector.metrics, manualPose:pose, squareMarker, squarePose, smoothedSquarePose, squareObservations, smoothedSquarePoses, squareAxes, squareDetectionMs}; }
function tick():void {
  if(!frozen)timing.display();
  if(!frozen && video.readyState>=2 && video.currentTime!==lastTime) {
    lastTime=video.currentTime; ctx.drawImage(video,0,0,320,240);
    const pixels=ctx.getImageData(0,0,320,240).data;
    if(frames%3===0){try{latestFrameQuality=analyzeCalibrationFrame(pixels,320,240);qualityStatus.textContent=`Frame check: edge sharpness ${latestFrameQuality.laplacianVariance.toFixed(1)}, brightness ${latestFrameQuality.meanLuminance.toFixed(0)}/255, clipped ${(latestFrameQuality.clippedFraction*100).toFixed(1)}%${latestFrameQuality.warnings.length?` · ${latestFrameQuality.warnings.join(' ')}`:' · no basic image-quality warning'}`;}catch{latestFrameQuality=undefined;}}
    const points=detector.detectAll(pixels,2);
    const ms=detector.metrics.durationMs; processing+=ms; maxProcessing=Math.max(maxProcessing,ms); frames++;
    if(visible && !points.length) losses++; visible=points.length>0;
    if(squareToggle.checked && performance.now()-lastSquareMs>=200){
      lastSquareMs=performance.now();const markers=squareDetector.detectAll(pixels,2);squareDetectionMs=performance.now()-lastSquareMs;
      squareObservations=markers.map(marker=>{
        let candidate:PlanarPose | null=null;
        if(calibration && calibration.width===video.videoWidth && calibration.height===video.videoHeight){
          const sx=320/calibration.width,sy=240/calibration.height,h=0.036;
          const scaled={...calibration,width:320,height:240,fx:calibration.fx*sx,fy:calibration.fy*sy,cx:calibration.cx*sx,cy:calibration.cy*sy};
          const corners=[[-h,-h],[h,-h],[h,h],[-h,h]];
          candidate=estimatePlanarPose(scaled,marker.corners.map((point,i)=>({objectX:corners[i][0],objectY:corners[i][1],pixelX:point.x,pixelY:point.y})));
        }
        return {marker,pose:candidate};
      });
      smoothedSquarePoses={};
      for(const id of squareIds){
        const matches=squareObservations.filter(observation=>observation.marker.weaponId===id);
        if(matches.length>1){squarePoseFilters[id].reset();continue;}
        const filtered=squarePoseFilters[id].update(matches[0]?.pose??null,matches[0]?.marker.weaponId??null,lastSquareMs);
        if(filtered)smoothedSquarePoses[id]=filtered;
      }
      squareMarker=squareObservations[0]?.marker??null;squarePose=squareObservations[0]?.pose??null;
      smoothedSquarePose=squareMarker?smoothedSquarePoses[squareMarker.weaponId]??null:null;
    }
    squareAxes={};
    if(squareToggle.checked)for(const {marker} of squareObservations){
      ctx.strokeStyle='#e7a6ff';ctx.lineWidth=2;ctx.beginPath();marker.corners.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.stroke();
      ctx.fillStyle='#fff';ctx.font='12px sans-serif';ctx.fillText(`square ${marker.weaponId}`,marker.corners[0].x,marker.corners[0].y-4);
      const filtered=smoothedSquarePoses[marker.weaponId];
      if(filtered && calibration && calibration.width===video.videoWidth && calibration.height===video.videoHeight){
        const sx=320/calibration.width,sy=240/calibration.height;
        const axes=projectPoseAxes({...calibration,width:320,height:240,fx:calibration.fx*sx,fy:calibration.fy*sy,cx:calibration.cx*sx,cy:calibration.cy*sy},filtered);
        if(axes){
          squareAxes[marker.weaponId]=axes;ctx.save();ctx.globalAlpha=filtered.held?0.4:1;ctx.lineWidth=2;
          for(const [point,color] of [[axes.x,'#ff5555'],[axes.y,'#58ff86'],[axes.z,'#5ab7ff']] as const){ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(axes.origin.x,axes.origin.y);ctx.lineTo(point.x,point.y);ctx.stroke();}
          ctx.restore();
        }
      }
    }
    if(handModel && handToggle.checked && performance.now()-lastHandMs>=100) {
      lastHandMs=performance.now();
      try { handResult=handModel.detectForVideo(video,lastHandMs); handInferenceFrames++; }
      catch(e) { handToggle.checked=false; handResult=undefined; status.textContent=`Hand tracking failed: ${String(e)}`; }
    }
    if(handResult && handToggle.checked) {
      const hands=handResult.landmarks.map((lm,i)=>({lm,classification:handResult?.handedness[i]?.[0]}))
        .filter(h=>h.lm.length===21 && h.classification && h.classification.score>=0.55 && /^(left|right)$/i.test(h.classification.categoryName));
      const sides=assignAnatomicalHandSides(hands.map(h=>h.classification!.categoryName),hands.map(h=>1-h.lm[9].x),previousHands);
      const next:Partial<Record<AnatomicalHandSide,number>>={};
      hands.forEach((hand,i)=>{
        const side=sides[i]; if(!side)return;
        next[side]=1-hand.lm[9].x;
        ctx.strokeStyle=side==='left'?'#ffbc69':'#82c8ff';ctx.lineWidth=2;ctx.beginPath();
        for(const [a,b] of edges){ctx.moveTo(hand.lm[a].x*320,hand.lm[a].y*240);ctx.lineTo(hand.lm[b].x*320,hand.lm[b].y*240);}ctx.stroke();
        ctx.fillStyle=ctx.strokeStyle;ctx.font='12px sans-serif';ctx.fillText(`${side} ${(hand.classification!.score).toFixed(2)}`,hand.lm[0].x*320,hand.lm[0].y*240);
      });
      previousHands=next;
    }
    for(const p of points) {
      const x=(1-p.x)*320,y=p.y*240,r=p.radius*320;
      ctx.strokeStyle='#00ffb3';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(x,y,r,(p.radiusY??p.radius)*240,0,0,2*Math.PI);ctx.stroke();
      ctx.fillStyle='#fff';ctx.font='12px sans-serif';ctx.fillText(`${p.weaponId??'ring'} ${(p.confidence??0).toFixed(2)}`,x-r,y-r-4);
    }
    display.textContent=JSON.stringify(metrics(),null,2);
  }
  animation=requestAnimationFrame(tick);
}
async function play():Promise<void> { reset(); await video.play(); startTiming(); status.textContent='Processing frames locally.'; animation=requestAnimationFrame(tick); }
handToggle.onchange=async()=>{
  const request=++handGeneration;
  if(!handToggle.checked){handResult=undefined;previousHands={};handModel?.close();handModel=undefined;return;}
  handToggle.disabled=true;status.textContent='Loading hand tracking model…';
  try {
    const {FilesetResolver,HandLandmarker}=await import('@mediapipe/tasks-vision');
    const vision=await FilesetResolver.forVisionTasks('/mediapipe/wasm');
    const options={runningMode:'VIDEO' as const,numHands:2,minHandDetectionConfidence:0.55,minHandPresenceConfidence:0.55,minTrackingConfidence:0.5};
    let model:HandLandmarker;
    try { model=await HandLandmarker.createFromOptions(vision,{...options,baseOptions:{modelAssetPath:'/mediapipe/hand_landmarker.task',delegate:'GPU'}}); }
    catch { model=await HandLandmarker.createFromOptions(vision,{...options,baseOptions:{modelAssetPath:'/mediapipe/hand_landmarker.task',delegate:'CPU'}}); }
    if(request!==handGeneration){model.close();return;}
    handModel=model;lastHandMs=-Infinity;status.textContent='Hand tracking ready.';
  } catch(e) { if(request===handGeneration){handToggle.checked=false;status.textContent=`Hand tracking unavailable: ${String(e)}`;} }
  finally { if(request===handGeneration)handToggle.disabled=false; }
};
squareToggle.onchange=()=>{squareMarker=null;squarePose=null;squareObservations=[];lastSquareMs=-Infinity;squareDetectionMs=null;resetSquareFilters();};
el<HTMLButtonElement>('camera').onclick=async()=>{
  stop(); const request=generation; status.textContent='Requesting camera access…';
  try { const acquired=await navigator.mediaDevices.getUserMedia({video:true,audio:false});if(request!==generation){acquired.getTracks().forEach(track=>track.stop());return;} stream=acquired;video.srcObject=stream;await play();if(request===generation){record.disabled=typeof MediaRecorder==='undefined';wizardStart.disabled=false;wizardStep.textContent='Camera ready. Enter your board dimensions and measured square width, then start the guide.';captureStatus.textContent='Start the capture guide when the checkerboard is ready.';activeDeviceId=acquired.getVideoTracks()[0]?.getSettings().deviceId??'';try{calibration=loadCameraCalibration(localStorage,activeDeviceId,video.videoWidth,video.videoHeight)??undefined;}catch{calibration=undefined;}if(calibration)poseStatus.textContent=`Saved calibration loaded: ${calibration.width} × ${calibration.height}.`; } }
  catch(e) { if(request===generation){stop();status.textContent=`Camera unavailable: ${e instanceof Error?e.message:String(e)}`;} }
};
el<HTMLButtonElement>('stop').onclick=()=>{ stop();status.textContent='Stopped.'; };
wizardStart.onclick=()=>{
  const settings={columns:Number(el<HTMLInputElement>('board-cols').value),rows:Number(el<HTMLInputElement>('board-rows').value),squareMillimetres:Number(el<HTMLInputElement>('board-square-mm').value)};
  if(!stream){wizardStep.textContent='Start a camera before beginning the capture guide.';return;}
  if(!validBoardSettings(settings)){wizardStep.textContent='Enter 3–50 internal corners per side and a measured square width from 0.1–1000 mm.';return;}
  wizardIndex=0;wizardSession=Date.now().toString(36);capturedFingerprints=[];updateWizard();captureStatus.textContent='Ready. Follow each view prompt, check image clarity, then save the frame.';
};
wizardReset.onclick=()=>{wizardIndex=-1;updateWizard();captureStatus.textContent='Capture guide reset. Existing downloaded frames remain in your download folder.';};
boardQuality.onchange=()=>{captureButton.disabled=wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || !boardQuality.checked;};
captureButton.onclick=()=>{
  if(!stream || video.readyState<2 || video.videoWidth<=0 || video.videoHeight<=0){captureStatus.textContent='Start a camera before capturing.';return;}
  if(wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || !boardQuality.checked){captureStatus.textContent='Start the guide and confirm the board is sharp and fully visible.';return;}
  const request=generation, frame=document.createElement('canvas');frame.width=video.videoWidth;frame.height=video.videoHeight;
  const context=frame.getContext('2d');if(!context){captureStatus.textContent='Frame capture is unavailable.';return;}
  try{
    context.drawImage(video,0,0);captureButton.disabled=true;
    const checkCanvas=document.createElement('canvas');checkCanvas.width=160;checkCanvas.height=120;
    const checkContext=checkCanvas.getContext('2d',{willReadFrequently:true});
    if(!checkContext){captureButton.disabled=false;captureStatus.textContent='Could not inspect frame quality.';return;}
    checkContext.drawImage(frame,0,0,160,120);
    const quality=analyzeCalibrationFrame(checkContext.getImageData(0,0,160,120).data,160,120);
    const duplicate=capturedFingerprints.some(previous=>fingerprintDistance(previous,quality.fingerprint)<=4);
    if((quality.warnings.length || duplicate) && !qualityOverride.checked){
      captureButton.disabled=false;
      captureStatus.textContent=duplicate?'This view looks too similar to an earlier capture. Move or tilt the board, or use the manual override if the pose really changed.':`Frame quality needs review: ${quality.warnings.join(' ')} Capture anyway only if the board is clear. (Sharpness ${quality.laplacianVariance.toFixed(1)}, brightness ${quality.meanLuminance.toFixed(0)}/255.)`;
      return;
    }
    frame.toBlob(blob=>{
      if(request!==generation)return;
      captureButton.disabled=wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || !boardQuality.checked;
      if(!blob){captureStatus.textContent='Could not encode the camera frame.';return;}
      const viewNumber=wizardIndex+1;
      capturedFingerprints.push(quality.fingerprint);
      const url=URL.createObjectURL(blob), link=document.createElement('a');link.href=url;link.download=`palmstrike-checkerboard-${wizardSession}-${String(viewNumber).padStart(2,'0')}.png`;link.click();captureCount++;
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      captureStatus.textContent=`View ${viewNumber} saved at ${frame.width} × ${frame.height}; sharpness ${quality.laplacianVariance.toFixed(1)}, brightness ${quality.meanLuminance.toFixed(0)}/255, clipped ${(quality.clippedFraction*100).toFixed(1)}%. Move and tilt the board as prompted.`;
      wizardIndex++;updateWizard();
    },'image/png');
  }catch(error){captureButton.disabled=wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || !boardQuality.checked;captureStatus.textContent=`Frame capture failed: ${String(error)}`;}
};
el<HTMLInputElement>('calibration').onchange=async e=>{
  const input=e.currentTarget as HTMLInputElement, f=input.files?.[0]; calibration=undefined;pose=null;squarePose=null;squareObservations=[];resetSquareFilters();
  if(!f)return;
  const request=generation;
  try { const candidate=JSON.parse(await f.text()) as CameraCalibration;if(request!==generation)return;if(!candidate || !validCalibration(candidate)) throw new Error('invalid calibration fields');calibration=candidate;poseStatus.textContent=`Calibration loaded: ${candidate.width} × ${candidate.height}.`; }
  catch(error){if(request===generation)poseStatus.textContent=`Calibration rejected: ${String(error)}`;}
};
el<HTMLButtonElement>('save-calibration').onclick=()=>{
  if(!stream || !activeDeviceId || !calibration || calibration.width!==video.videoWidth || calibration.height!==video.videoHeight){poseStatus.textContent='Start a camera and load calibration for its exact resolution first.';return;}
  try{poseStatus.textContent=saveCameraCalibration(localStorage,activeDeviceId,calibration)?'Calibration saved locally for this camera and resolution.':'Could not save calibration.';}catch{poseStatus.textContent='Local storage is unavailable.';}
};
el<HTMLButtonElement>('reset-calibration').onclick=()=>{
  if(!stream || !activeDeviceId){poseStatus.textContent='Start a camera to reset its saved calibration.';return;}
  try{const ok=resetCameraCalibration(localStorage,activeDeviceId,video.videoWidth,video.videoHeight);if(ok){calibration=undefined;pose=null;squarePose=null;squareObservations=[];resetSquareFilters();}poseStatus.textContent=ok?'Saved camera calibration removed.':'Could not remove calibration.';}catch{poseStatus.textContent='Local storage is unavailable.';}
};
el<HTMLButtonElement>('freeze').onclick=()=>{if(video.readyState<2 || video.paused || video.ended){poseStatus.textContent='Start a video first.';return;}frozen=true;pauseTiming();selected=[];pose=null;poseStatus.textContent='Select four square corners in marker order.';};
el<HTMLButtonElement>('resume').onclick=()=>{if(frozen){frozen=false;startTiming();}selected=[];pose=null;lastTime=-1;poseStatus.textContent='Preview resumed.';};
el<HTMLButtonElement>('clear-points').onclick=()=>{selected=[];pose=null;poseStatus.textContent='Freeze a new frame to select corners again.';if(frozen){frozen=false;startTiming();}lastTime=-1;};
canvas.addEventListener('click',event=>{
  if(!frozen || selected.length>=4)return;
  const rect=canvas.getBoundingClientRect();selected.push({x:(event.clientX-rect.left)*320/rect.width,y:(event.clientY-rect.top)*240/rect.height});
  const p=selected[selected.length-1];ctx.fillStyle='#ffdf55';ctx.beginPath();ctx.arc(p.x,p.y,3,0,2*Math.PI);ctx.fill();
  if(selected.length<4){poseStatus.textContent=`Selected ${selected.length}/4 corners.`;return;}
  const size=Number(el<HTMLInputElement>('marker-size').value)/1000;
  if(!calibration || calibration.width!==video.videoWidth || calibration.height!==video.videoHeight || !Number.isFinite(size) || size<0.001 || size>1){poseStatus.textContent='Calibration must match the video resolution and size must be 1–1000 mm.';return;}
  const sx=320/calibration.width,sy=240/calibration.height;
  const scaled={...calibration,width:320,height:240,fx:calibration.fx*sx,fy:calibration.fy*sy,cx:calibration.cx*sx,cy:calibration.cy*sy};
  const h=size/2, corners=[[-h,-h],[h,-h],[h,h],[-h,h]];
  pose=estimatePlanarPose(scaled,selected.map((point,i)=>({objectX:corners[i][0],objectY:corners[i][1],pixelX:point.x,pixelY:point.y})));
  poseStatus.textContent=pose?`Experimental estimate (metres): ${pose.translation.map(v=>v.toFixed(3)).join(', ')}; reprojection RMS ${pose.reprojectionErrorPx.toFixed(2)} px. Planar ambiguity is unresolved.`:'Pose rejected. Check calibration, corner order and marker dimensions.';
  display.textContent=JSON.stringify(metrics(),null,2);
});
file.onchange=async()=>{ const selected=file.files?.[0];if(!selected)return;stop();sourceUrl=URL.createObjectURL(selected);video.src=sourceUrl;video.loop=false;try{await play();}catch(e){status.textContent=`Cannot play video: ${String(e)}`;} };
video.addEventListener('ended',()=>{pauseTiming();cancelAnimationFrame(animation);status.textContent='Replay finished.';display.textContent=JSON.stringify(metrics(),null,2);});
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
window.addEventListener('pagehide',()=>{stop();handGeneration++;handModel?.close();handModel=undefined;if(downloadUrl)URL.revokeObjectURL(downloadUrl);});
