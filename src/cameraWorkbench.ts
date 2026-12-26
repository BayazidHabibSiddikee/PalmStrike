import { publicAssetUrl } from './game/publicAssetUrl.ts';
import { MarkerDetector, type MarkerWeaponId } from './input/weaponMarker.ts';
import { assignAnatomicalHandSides, type AnatomicalHandSide } from './input/handMapping.ts';
import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { assessCalibrationModel, validCalibration, type CameraCalibration } from './input/cameraCalibration.ts';
import { estimatePlanarPose, type PlanarPose } from './input/planarPose.ts';
import { estimateCheckerboardPose } from './input/checkerboardPose.ts';
import { assessCalibrationViewDiversity, calibrationViewSignature, isDistinctCalibrationView, type CalibrationViewSignature } from './input/calibrationViewDiversity.ts';
import { listCameraCalibrations, loadCameraCalibration, resetCameraCalibration, saveCameraCalibration } from './input/calibrationStore.ts';
import { WorkbenchTiming } from './input/workbenchTiming.ts';
import { DEFAULT_SQUARE_MARKER_OPTIONS, SquareMarkerDetector, type SquareMarker, type SquareMarkerDetectorOptions } from './input/squareMarker.ts';
import { SquareMarkerTracker } from './input/squareMarkerTracking.ts';
import { PoseFilter, type FilteredPose } from './input/poseFilter.ts';
import { projectPosePreview } from './input/posePreview.ts';
import { projectPoseAxes, type ProjectedPoseAxes } from './input/poseAxes.ts';
import { analyzeCalibrationBoardFrame, analyzeCalibrationFrame, assessCalibrationGrid, CALIBRATION_VIEWS, calibrationCommand, fingerprintDistance, validBoardSettings, type CalibrationFrameQuality, type CalibrationGridQuality } from './input/calibrationWizard.ts';
import { readCalibrationErrorReport } from './input/calibrationReport.ts';
import { PoseDiagnosticHistory, poseDiagnosticSample } from './input/poseDiagnostics.ts';
import { WorkbenchPerformanceHistory, type WorkbenchPerformanceSample } from './input/workbenchPerformance.ts';
import { evaluateTrackingFixture, type TrackingBenchmarkReport } from './input/trackingBenchmark.ts';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const video=el<HTMLVideoElement>('video'), canvas=el<HTMLCanvasElement>('view');
const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
const status=el<HTMLElement>('status'), display=el<HTMLElement>('metrics');
const record=el<HTMLButtonElement>('record'), endRecord=el<HTMLButtonElement>('end-record');
const replayControls=el<HTMLFieldSetElement>('replay-controls'), replayPlay=el<HTMLButtonElement>('replay-play');
const replayTimeline=el<HTMLInputElement>('replay-timeline'), replaySpeed=el<HTMLSelectElement>('replay-speed'), replayTime=el<HTMLOutputElement>('replay-time');
const download=el<HTMLAnchorElement>('download'), file=el<HTMLInputElement>('file');
const trackingFixtureFile=el<HTMLInputElement>('tracking-benchmark-file'),trackingRadius=el<HTMLInputElement>('tracking-benchmark-radius');
const trackingRun=el<HTMLButtonElement>('tracking-benchmark-run'),trackingExport=el<HTMLButtonElement>('tracking-benchmark-export');
const trackingStatus=el<HTMLElement>('tracking-benchmark-status'),trackingReportEl=el<HTMLElement>('tracking-benchmark-report');
let trackingReport:TrackingBenchmarkReport|undefined;
const detector=new MarkerDetector(320,240);
let squareDetector=new SquareMarkerDetector(320,240);
const squareTracker=new SquareMarkerTracker(2,180,420),squareToggle=el<HTMLInputElement>('square-marker');
const squareThresholdInputs:Record<keyof SquareMarkerDetectorOptions,HTMLInputElement>={
  minContrast:el<HTMLInputElement>('square-min-contrast'),minBoundsArea:el<HTMLInputElement>('square-min-area'),
  maxBoundsAreaFraction:el<HTMLInputElement>('square-max-area-fraction'),minComponentPixels:el<HTMLInputElement>('square-min-component'),
  minBorderCellVotes:el<HTMLInputElement>('square-min-border'),maxPayloadErrors:el<HTMLInputElement>('square-max-errors'),
  minPayloadMargin:el<HTMLInputElement>('square-min-margin'),poseLandmarkCount:el<HTMLInputElement>('square-pose-landmarks'),
};
const squareThresholdStatus=el<HTMLElement>('square-threshold-status');
let squareMarker:SquareMarker | null=null, squarePose:PlanarPose | null=null, lastSquareMs=-Infinity, squareDetectionMs:number | null=null;
const squareIds:MarkerWeaponId[]=['chevalier_sword','soulsucker_sword'];
const squarePoseFilters=new Map<number,PoseFilter>();
let squareObservations:Array<{trackId:number;identityChanged:boolean;detected:boolean;ageMs:number;marker:SquareMarker;pose:PlanarPose | null;filteredPose?:FilteredPose}> = [];
let smoothedSquarePoses:Partial<Record<MarkerWeaponId,FilteredPose>>={};let smoothedSquarePose:FilteredPose | null=null;
let smoothedSquareTrackPoses:Record<number,FilteredPose>={};
let squareAxes:Partial<Record<MarkerWeaponId,ProjectedPoseAxes>>={},squareTrackAxes:Record<number,ProjectedPoseAxes>={};
const poseHistory=new PoseDiagnosticHistory(180);
const performanceHistory=new WorkbenchPerformanceHistory(120);
let lastPerformanceSampleAt=-Infinity;
const confidenceChart=el<HTMLCanvasElement>('confidence-chart'),qualityChart=el<HTMLCanvasElement>('pose-quality-chart');
const confidenceChartCtx=confidenceChart.getContext('2d'),qualityChartCtx=qualityChart.getContext('2d');
const posePreviewCanvas=el<HTMLCanvasElement>('pose-3d-preview'),posePreviewCtx=posePreviewCanvas.getContext('2d');
const latencyChart=el<HTMLCanvasElement>('latency-chart'),fpsChart=el<HTMLCanvasElement>('fps-chart');
const latencyChartCtx=latencyChart.getContext('2d'),fpsChartCtx=fpsChart.getContext('2d');
const poseCompareBody=el<HTMLTableSectionElement>('pose-comparison-body');
const compareRows:Record<MarkerWeaponId,HTMLTableRowElement>={
  chevalier_sword:poseCompareBody.querySelector('[data-pose-id="chevalier_sword"]')!,
  soulsucker_sword:poseCompareBody.querySelector('[data-pose-id="soulsucker_sword"]')!,
};
const poseColors:Record<MarkerWeaponId,string>={chevalier_sword:'#ffbd69',soulsucker_sword:'#86c8ff'};
const tupleText=(value:readonly number[]|null,digits=3)=>value?value.map(part=>part.toFixed(digits)).join(', '):'—';
function plotBase(canvas:HTMLCanvasElement,context:CanvasRenderingContext2D|null,height:number):{width:number;height:number}|null {
  if(!context)return null;
  const cssWidth=Math.max(320,canvas.clientWidth),dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(cssWidth*dpr);canvas.height=Math.round(height*dpr);canvas.style.height=`${height}px`;
  context.setTransform(dpr,0,0,dpr,0,0);context.fillStyle='#0d151d';context.fillRect(0,0,cssWidth,height);
  return {width:cssWidth,height};
}
function drawConfidenceHistory():void {
  const dimensions=plotBase(confidenceChart,confidenceChartCtx,150);if(!dimensions||!confidenceChartCtx)return;
  const {width,height}=dimensions,ctx=confidenceChartCtx,left=42,right=12,top=12,bottom=26,plotW=width-left-right,plotH=height-top-bottom;
  ctx.font='11px system-ui';ctx.strokeStyle='#32414d';ctx.fillStyle='#9eacb7';ctx.lineWidth=1;
  for(let mark=0;mark<=4;mark++){const y=top+plotH*mark/4;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(width-right,y);ctx.stroke();ctx.fillText((1-mark/4).toFixed(mark===4?0:2),5,y+4);}
  for(const id of squareIds){const samples=poseHistory.get(id);if(!samples.length)continue;ctx.strokeStyle=poseColors[id];ctx.lineWidth=2;ctx.beginPath();
    samples.forEach((sample,index)=>{const x=left+plotW*index/Math.max(1,samples.length-1),y=top+plotH*(1-sample.confidence);if(index===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);});ctx.stroke();}
  ctx.fillStyle=poseColors.chevalier_sword;ctx.fillText('Chevalier',left, height-7);ctx.fillStyle=poseColors.soulsucker_sword;ctx.fillText('Soulsucker',left+92,height-7);
}
function drawPoseQualityHistory():void {
  const dimensions=plotBase(qualityChart,qualityChartCtx,220);if(!dimensions||!qualityChartCtx)return;
  const {width}=dimensions,ctx=qualityChartCtx,left=150,right=12,top=8,bottom=8,plotW=width-left-right,laneH=64;
  const lanes:[string,number,(sample:ReturnType<typeof poseDiagnosticSample>)=>number|null][]=[
    ['Reprojection RMS (px)',5,sample=>sample.reprojectionRmsPx],
    ['Raw ↔ filtered Δ position (m)',0.25,sample=>sample.translationResidualM],
    ['Raw ↔ filtered Δ rotation (°)',45,sample=>sample.rotationResidualDegrees],
  ];
  ctx.font='11px system-ui';
  lanes.forEach(([label,maxValue,getValue],lane)=>{
    const y0=top+lane*laneH;ctx.fillStyle='#c1ccd5';ctx.fillText(label,8,y0+13);ctx.strokeStyle='#32414d';ctx.beginPath();ctx.moveTo(left,y0+4);ctx.lineTo(width-right,y0+4);ctx.moveTo(left,y0+laneH-6);ctx.lineTo(width-right,y0+laneH-6);ctx.stroke();
    ctx.fillStyle='#82909a';ctx.fillText(`${maxValue}`,left-26,y0+13);
    for(const id of squareIds){const samples=poseHistory.get(id);if(!samples.length)continue;ctx.strokeStyle=poseColors[id];ctx.lineWidth=1.7;ctx.beginPath();let open=false;
      samples.forEach((sample,index)=>{const value=getValue(sample);if(value===null||!Number.isFinite(value)){open=false;return;}const x=left+plotW*index/Math.max(1,samples.length-1),y=y0+laneH-7-Math.min(1,Math.max(0,value/maxValue))*(laneH-15);if(!open){ctx.moveTo(x,y);open=true;}else ctx.lineTo(x,y);});ctx.stroke();}
  });
}
function drawPerformanceChart(
  canvas:HTMLCanvasElement,context:CanvasRenderingContext2D|null,height:number,
  lanes:readonly [string,string,number,(sample:WorkbenchPerformanceSample)=>number|null][],
):void {
  const dimensions=plotBase(canvas,context,height);if(!dimensions||!context)return;
  const {width}=dimensions,left=168,right=12,top=7,laneH=(height-20)/lanes.length,plotW=width-left-right,samples=performanceHistory.get();
  context.font='11px system-ui';
  lanes.forEach(([label,seriesLabel,maximum,getValue],lane)=>{
    const y0=top+lane*laneH;context.fillStyle='#c1ccd5';context.fillText(label,8,y0+13);context.strokeStyle='#32414d';context.beginPath();
    context.moveTo(left,y0+3);context.lineTo(width-right,y0+3);context.moveTo(left,y0+laneH-5);context.lineTo(width-right,y0+laneH-5);context.stroke();
    context.fillStyle='#82909a';context.fillText(`${maximum}`,left-30,y0+13);
    context.strokeStyle='#87d6ff';context.lineWidth=1.8;context.beginPath();let open=false;
    samples.forEach((sample,index)=>{const value=getValue(sample);if(value===null||!Number.isFinite(value)){open=false;return;}
      const x=left+plotW*index/Math.max(1,samples.length-1),y=y0+laneH-6-Math.min(1,Math.max(0,value/maximum))*(laneH-15);
      if(!open){context.moveTo(x,y);open=true;}else context.lineTo(x,y);});context.stroke();
    context.fillStyle='#9eacb7';context.fillText(seriesLabel,width-right-72,y0+13);
  });
}
function drawPerformanceCharts():void {
  drawPerformanceChart(latencyChart,latencyChartCtx,192,[
    ['Marker detector (ms)','0–40 ms',40,sample=>sample.markerDetectionMs],
    ['Square marker (ms)','0–40 ms',40,sample=>sample.squareDetectionMs],
    ['Checkerboard worker (ms)','0–40 ms',40,sample=>sample.checkerboardDetectionMs],
  ]);
  drawPerformanceChart(fpsChart,fpsChartCtx,192,[
    ['Processed frame rate','0–60 fps',60,sample=>sample.processedFps],
    ['Workbench display rate','0–60 fps',60,sample=>sample.displayFps],
    ['Observed video callbacks','0–60 fps',60,sample=>sample.observedVideoFps],
  ]);
}
function samplePerformance(now:number):void {
  if(now-lastPerformanceSampleAt<250)return;
  const rates=timing.snapshot(now,frames);
  performanceHistory.push({timeMs:now,markerDetectionMs:detector.metrics.durationMs,
    squareDetectionMs:squareToggle.checked?squareDetectionMs:null,
    checkerboardDetectionMs:wizardIndex>=0&&calibrationDetection?calibrationDetection.durationMs:null,
    processedFps:rates.processedFps,displayFps:rates.workbenchDisplayFps,
    observedVideoFps:videoCallbackSupported?rates.observedVideoFps:null,
    missedVideoCallbacks:videoCallbackSupported?rates.missedVideoCallbacks:null});
  lastPerformanceSampleAt=now;drawPerformanceCharts();
}
function updatePoseDiagnostics():void {
  for(const id of squareIds){const row=compareRows[id],samples=poseHistory.get(id),sample=samples.length?samples[samples.length-1]:null;
    const fields:Record<string,string>={rawPosition:tupleText(sample?.rawPosition??null),filteredPosition:tupleText(sample?.filteredPosition??null),
      rawOrientation:tupleText(sample?.rawOrientation??null),filteredOrientation:tupleText(sample?.filteredOrientation??null),
      residual:`${sample?.translationResidualM===null||!sample? '—':sample.translationResidualM.toFixed(3)+' m'} / ${sample?.rotationResidualDegrees===null||!sample?'—':sample.rotationResidualDegrees.toFixed(1)+'°'}`,
      state:sample?`${sample.detected?'tracked':'lost'}${sample.held?' · held':''}${sample.predictionMs>0?` · predicted ${sample.predictionMs.toFixed(0)} ms`:''} · ${(sample.confidence*100).toFixed(0)}%`:'waiting'};
    for(const [field,value]of Object.entries(fields)){const cell=row.querySelector<HTMLElement>(`[data-field="${field}"]`);if(cell)cell.textContent=value;}
  }
  drawPosePreview();drawConfidenceHistory();drawPoseQualityHistory();
}
function drawPosePreview():void {
  const context=posePreviewCtx,canvas=posePreviewCanvas;if(!context)return;
  const width=canvas.width,height=canvas.height;context.clearRect(0,0,width,height);context.fillStyle='#0d151d';context.fillRect(0,0,width,height);
  const project=(x:number,y:number,z:number)=>({x:width*0.78+(x-z*0.35)*Math.min(width/2.8,height/1.5),y:height*0.8+(y-z*0.3)*Math.min(width/2.8,height/1.5)});
  const camera=project(0,0,0),far=project(0,0,2.2);context.save();context.setLineDash([5,5]);context.strokeStyle='#667784';context.beginPath();context.moveTo(camera.x,camera.y);context.lineTo(far.x,far.y);context.stroke();context.restore();
  context.fillStyle='#dce6eb';context.beginPath();context.arc(camera.x,camera.y,5,0,Math.PI*2);context.fill();context.font='12px system-ui';context.fillText('camera',camera.x+8,camera.y+4);
  const seen=new Set<number>(),colors:Record<MarkerWeaponId,string>={chevalier_sword:'#ffbd69',soulsucker_sword:'#86c8ff'};
  for(const observation of squareObservations){const pose=observation.filteredPose;if(!pose||seen.has(observation.trackId))continue;seen.add(observation.trackId);
    const geometry=projectPosePreview(pose,width,height);if(!geometry)continue;
    context.save();context.globalAlpha=pose.held?0.45:1;context.strokeStyle=colors[observation.marker.weaponId];context.fillStyle=colors[observation.marker.weaponId]+'33';context.lineWidth=2;
    context.beginPath();geometry.corners.forEach((point,index)=>index?context.lineTo(point.x,point.y):context.moveTo(point.x,point.y));context.closePath();context.fill();context.stroke();
    for(const [point,color,label] of [[geometry.axes.x,'#ff5555','X'],[geometry.axes.y,'#58ff86','Y'],[geometry.axes.z,'#5ab7ff','Z']] as const){context.strokeStyle=color;context.beginPath();context.moveTo(geometry.center.x,geometry.center.y);context.lineTo(point.x,point.y);context.stroke();context.fillStyle=color;context.fillText(label,point.x+3,point.y-3);}
    context.fillStyle=colors[observation.marker.weaponId];context.font='12px system-ui';context.fillText(`${observation.marker.weaponId} · track ${observation.trackId}${pose.held?' · held':''}`,geometry.center.x+7,geometry.center.y-8);context.restore();
  }
  context.fillStyle='#c3d0d8';context.font='12px system-ui';context.fillText('Local axes: X red · Y green · Z blue',18,height-12);
  if(!seen.size){context.fillStyle='#aebbc4';context.font='14px system-ui';context.fillText('Enable square-marker detection to show a metric 3D pose.',18,30);}
}
function resetSquareFilters(clearHistory=true):void {squareTracker.reset();squarePoseFilters.clear();smoothedSquarePoses={};smoothedSquareTrackPoses={};smoothedSquarePose=null;squareAxes={};squareTrackAxes={};if(clearHistory)poseHistory.clear();updatePoseDiagnostics();}
const handToggle=el<HTMLInputElement>('hands');
const edges: Array<[number,number]> = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
let handModel:HandLandmarker | undefined, handGeneration=0, lastHandMs=-Infinity, handInferenceFrames=0;
let handResult:ReturnType<HandLandmarker['detectForVideo']> | undefined;
let previousHands:Partial<Record<AnatomicalHandSide,number>>={};
let stream:MediaStream | undefined, recorder:MediaRecorder | undefined, sourceUrl:string | undefined, downloadUrl:string | undefined;
let replayActive=false,replayFrameDuration=1/30,lastReplayMediaTime:number|undefined,replayFramePending=false;
let animation=0, videoCallback=0, generation=0, lastTime=-1, frames=0, losses=0, visible=false, processing=0, maxProcessing=0;
let timing=new WorkbenchTiming();
const videoCallbackSupported=typeof video.requestVideoFrameCallback==='function';
let calibration:CameraCalibration | undefined, pose:PlanarPose | null=null, frozen=false;
let activeDeviceId='';
let selected:Array<{x:number;y:number}>=[];
const poseStatus=el<HTMLElement>('pose-status');
const calibrationProfiles=el<HTMLSelectElement>('calibration-profile'),loadProfileButton=el<HTMLButtonElement>('load-calibration-profile'),deleteProfileButton=el<HTMLButtonElement>('delete-calibration-profile');
function refreshCalibrationProfiles():void {
  const selected=calibrationProfiles.value;calibrationProfiles.replaceChildren();
  let profiles:ReturnType<typeof listCameraCalibrations>=[];
  try{if(activeDeviceId)profiles=listCameraCalibrations(localStorage,activeDeviceId);}catch{/* Storage may be unavailable in private browsing. */}
  for(const profile of profiles){const option=document.createElement('option');option.value=`${profile.width}x${profile.height}`;option.textContent=`${profile.width} × ${profile.height}`;calibrationProfiles.append(option);}
  if(!profiles.length){const option=document.createElement('option');option.value='';option.textContent=activeDeviceId?'No saved profiles for this camera':'Start a camera to list saved profiles';calibrationProfiles.append(option);}
  calibrationProfiles.value=profiles.some(profile=>`${profile.width}x${profile.height}`===selected)?selected:
    profiles.find(profile=>profile.width===video.videoWidth&&profile.height===video.videoHeight)?`${video.videoWidth}x${video.videoHeight}`:calibrationProfiles.options[0].value;
  loadProfileButton.disabled=!activeDeviceId||!calibrationProfiles.value;deleteProfileButton.disabled=loadProfileButton.disabled;
}
const calibrationReportInput=el<HTMLInputElement>('calibration-report'),calibrationReportStatus=el<HTMLElement>('calibration-report-status'),calibrationReportView=el<HTMLElement>('calibration-report-view');
const captureButton=el<HTMLButtonElement>('capture-calibration'), captureStatus=el<HTMLElement>('capture-status');
let captureCount=0;
const wizardStart=el<HTMLButtonElement>('wizard-start'), wizardReset=el<HTMLButtonElement>('wizard-reset');
const wizardStep=el<HTMLElement>('wizard-step'), wizardProgress=el<HTMLProgressElement>('wizard-progress');
const wizardCount=el<HTMLElement>('wizard-count'), boardQuality=el<HTMLInputElement>('board-quality');
const qualityOverride=el<HTMLInputElement>('quality-override'), qualityStatus=el<HTMLElement>('quality-status');
const wizardCommand=el<HTMLInputElement>('wizard-command');
const chessStatus=el<HTMLElement>('chess-status'), autoCapture=el<HTMLInputElement>('auto-capture');
let wizardIndex=-1;
let wizardSession='';
let capturedFingerprints:string[]=[];
let capturedViewSignatures:CalibrationViewSignature[]=[];
interface CalibrationCorner {x:number;y:number;u:number;v:number;score:number}
interface CalibrationDetection {corners:CalibrationCorner[];width:number;height:number;sourceWidth:number;sourceHeight:number;columns:number;rows:number;durationMs:number;cellSize:number|null;coverage:number;perspectiveScaleChange:number;quality:CalibrationFrameQuality & {coverage:number};gridQuality:CalibrationGridQuality;pose:ReturnType<typeof estimateCheckerboardPose>}
let calibrationVisionWorker:Worker|undefined, calibrationVisionPending=false, calibrationVisionRequest=0;
let lastCalibrationVisionMs=-Infinity, calibrationDetection:CalibrationDetection|undefined;
let priorCalibrationCorners:CalibrationCorner[]|undefined, stableCalibrationFrames=0;
let automaticCapturePending=false;
function hasCalibrationVideoSource():boolean { return !!stream || replayActive; }
const calibrationDetectCanvas=document.createElement('canvas');
const calibrationDetectContext=calibrationDetectCanvas.getContext('2d',{willReadFrequently:true});
function stopCalibrationVision():void {
  calibrationVisionWorker?.terminate();calibrationVisionWorker=undefined;calibrationVisionPending=false;
  calibrationDetection=undefined;priorCalibrationCorners=undefined;stableCalibrationFrames=0;lastCalibrationVisionMs=-Infinity;
  automaticCapturePending=false;
  autoCapture.checked=false;autoCapture.disabled=true;
}
function startCalibrationVision():void {
  stopCalibrationVision();
  try {
    const worker=new Worker(new URL('./input/calibrationVision.worker.ts',import.meta.url),{type:'module'});
    calibrationVisionWorker=worker;chessStatus.textContent='Starting local checkerboard detector…';
    worker.onmessage=(event:MessageEvent<CalibrationDetection & {id:number;error?:string}>)=>{
      if(worker!==calibrationVisionWorker)return;
      calibrationVisionPending=false;
      if(event.data.error){chessStatus.textContent=`Checkerboard detector error: ${event.data.error}. Manual frame capture remains available.`;autoCapture.disabled=true;return;}
      const observation=event.data;
      const expected=Number(el<HTMLInputElement>('board-cols').value)*Number(el<HTMLInputElement>('board-rows').value);
      if(observation.corners.length===expected){
        let gridQuality:CalibrationGridQuality;
        try{gridQuality=assessCalibrationGrid(observation.corners,observation.columns,observation.rows);}
        catch{calibrationDetection=undefined;chessStatus.textContent='Checkerboard detector returned an invalid corner grid. Keep all inner corners visible.';return;}
        const image=calibrationDetectContext?.getImageData(0,0,observation.width,observation.height).data;
        let boardQuality:CalibrationDetection['quality'] | undefined;
        try{boardQuality=image?analyzeCalibrationBoardFrame(image,observation.width,observation.height,observation.corners):undefined;}catch{boardQuality=undefined;}
        if(!boardQuality){calibrationDetection=undefined;chessStatus.textContent='Checkerboard was detected but its image quality could not be assessed. Keep the full board visible.';return;}
        const top:number[]=[],bottom:number[]=[],left:number[]=[],right:number[]=[];
        for(const corner of observation.corners){
          const index=corner.v*observation.columns+corner.u;
          const next=corner.u+1<observation.columns?observation.corners[index+1]:undefined;
          const below=corner.v+1<observation.rows?observation.corners[index+observation.columns]:undefined;
          if(next){const distance=Math.hypot(next.x-corner.x,next.y-corner.y);if(corner.v===0)top.push(distance);if(corner.v===observation.rows-1)bottom.push(distance);}
          if(below){const distance=Math.hypot(below.x-corner.x,below.y-corner.y);if(corner.u===0)left.push(distance);if(corner.u===observation.columns-1)right.push(distance);}
        }
        const mean=(items:number[])=>items.reduce((sum,value)=>sum+value,0)/Math.max(1,items.length);
        const horizontalA=mean(top),horizontalB=mean(bottom),verticalA=mean(left),verticalB=mean(right);
        const perspectiveScaleChange=100*Math.max(Math.abs(horizontalA-horizontalB)/Math.max(1,(horizontalA+horizontalB)/2),Math.abs(verticalA-verticalB)/Math.max(1,(verticalA+verticalB)/2));
        // Use the detected board hull area. Its axis-aligned bounding box can
        // overstate coverage badly when the board is rotated in the image.
        const coverage=boardQuality.coverage;
        const boardPose=calibration?estimateCheckerboardPose(calibration,observation.corners,observation.columns,observation.rows,
          Number(el<HTMLInputElement>('board-square-mm').value),observation.sourceWidth,observation.sourceHeight,observation.width,observation.height):null;
        calibrationDetection={...observation,coverage,perspectiveScaleChange,quality:boardQuality,gridQuality,pose:boardPose};
        const warnings=[...gridQuality.warnings,...boardQuality.warnings];
      const cornerScore=gridQuality.medianCornerScore===null?'':`, detector corner score median ${gridQuality.medianCornerScore.toFixed(3)}, minimum ${gridQuality.minimumCornerScore!.toFixed(3)} (higher is better; model-specific)`;
      qualityStatus.textContent=`Checkerboard quality: edge sharpness ${boardQuality.laplacianVariance.toFixed(1)}, brightness ${boardQuality.meanLuminance.toFixed(0)}/255, clipped ${(boardQuality.clippedFraction*100).toFixed(1)}%, coverage ${(boardQuality.coverage*100).toFixed(1)}%, grid spacing CV ${(gridQuality.spacingCoefficientOfVariation*100).toFixed(1)}%, line residual ${(gridQuality.lineResidualRatio*100).toFixed(1)}%${cornerScore}${warnings.length?` · ${warnings.join(' ')}`:' · suitable for capture'}`;
      }else calibrationDetection=undefined;
      if(calibrationDetection && priorCalibrationCorners?.length===calibrationDetection.corners.length){
        let squared=0;
        for(let i=0;i<calibrationDetection.corners.length;i++){
          const a=calibrationDetection.corners[i],b=priorCalibrationCorners[i];
          const dx=(a.x-b.x)*observation.sourceWidth/observation.width,dy=(a.y-b.y)*observation.sourceHeight/observation.height;
          squared+=dx*dx+dy*dy;
        }
        stableCalibrationFrames=Math.sqrt(squared/calibrationDetection.corners.length)<1.25?stableCalibrationFrames+1:0;
      }else stableCalibrationFrames=0;
      priorCalibrationCorners=calibrationDetection?.corners;
      if(!calibrationDetection){chessStatus.textContent=`No complete ${el<HTMLInputElement>('board-cols').value} × ${el<HTMLInputElement>('board-rows').value} checkerboard found. Keep all inner corners visible.`;return;}
      const boardPose=calibrationDetection.pose;
      const poseSummary=boardPose?` · experimental planar calibrated pose estimate: x ${boardPose.pose.translation[0].toFixed(3)} m, y ${boardPose.pose.translation[1].toFixed(3)} m, z ${boardPose.pose.translation[2].toFixed(3)} m, tilt ${boardPose.tiltDegrees.toFixed(1)}°, reprojection ${boardPose.pose.reprojectionErrorPx.toFixed(2)} px; planar ambiguity is unresolved`:' · pose needs matching camera intrinsics';
      chessStatus.textContent=`Found ${expected} subpixel corners · corner coverage ${(calibrationDetection.coverage*100).toFixed(1)}% · perspective scale change ${calibrationDetection.perspectiveScaleChange.toFixed(1)}%${poseSummary} · ${observation.durationMs.toFixed(1)} ms · ${stableCalibrationFrames>=3?'stable':`stability ${stableCalibrationFrames}/3`}.`;
      const signature=calibrationViewSignature(observation.corners,observation.columns,observation.rows,observation.width,observation.height,
        calibrationDetection.perspectiveScaleChange,boardPose?.pose);
      const newView=!!signature && isDistinctCalibrationView(signature,capturedViewSignatures);
      const matchingIntrinsics=!!calibration && calibration.width===observation.sourceWidth && calibration.height===observation.sourceHeight;
      const repeatedFingerprint=capturedFingerprints.some(hash=>fingerprintDistance(hash,calibrationDetection!.quality.fingerprint)<=4);
      if(autoCapture.checked && stableCalibrationFrames>=3 && calibrationDetection.coverage>=0.05 && calibrationDetection.quality.warnings.length===0 && calibrationDetection.gridQuality.warnings.length===0 &&
        (!matchingIntrinsics||!!boardPose) && newView){
        if(!repeatedFingerprint)captureCalibrationFrame(true);
        else chessStatus.textContent+=' · image is too similar to a saved view; change board position, distance or tilt';
      }else if(autoCapture.checked && stableCalibrationFrames>=3 && matchingIntrinsics&&!boardPose)chessStatus.textContent+=' · waiting for a valid experimental planar pose estimate';
      else if(autoCapture.checked && stableCalibrationFrames>=3 && !newView)chessStatus.textContent+=` · waiting for a distinct ${matchingIntrinsics?'experimental planar pose estimate':'board view'}`;
      else if(autoCapture.checked && stableCalibrationFrames>=3 && calibrationDetection.coverage<0.05)chessStatus.textContent+=' · move the board closer so it covers at least 5% of the camera image';
      else if(autoCapture.checked && stableCalibrationFrames>=3 && (calibrationDetection.quality.warnings.length||calibrationDetection.gridQuality.warnings.length))chessStatus.textContent+=' · improve board sharpness, exposure or visibility before automatic capture';
    };
    worker.onerror=(event)=>{
      if(worker!==calibrationVisionWorker)return;
      chessStatus.textContent=`Live detector unavailable: ${event.message}. Manual frame capture remains available.`;
      worker.terminate();calibrationVisionWorker=undefined;calibrationVisionPending=false;autoCapture.disabled=true;
    };
    autoCapture.disabled=false;
  }catch(error){chessStatus.textContent=`Live detector could not start: ${String(error)}. Manual frame capture remains available.`;}
}
function sendCalibrationVisionFrame(now:number):void {
  const worker=calibrationVisionWorker;
  if(!worker || calibrationVisionPending || wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || !calibrationDetectContext ||
    video.readyState<2 || now-lastCalibrationVisionMs<180)return;
  lastCalibrationVisionMs=now;
  const sourceWidth=video.videoWidth,sourceHeight=video.videoHeight,scale=Math.min(1,960/sourceWidth,720/sourceHeight);
  const width=Math.max(9,Math.round(sourceWidth*scale)),height=Math.max(9,Math.round(sourceHeight*scale));
  if(calibrationDetectCanvas.width!==width)calibrationDetectCanvas.width=width;
  if(calibrationDetectCanvas.height!==height)calibrationDetectCanvas.height=height;
  try{
    calibrationDetectContext.drawImage(video,0,0,calibrationDetectCanvas.width,calibrationDetectCanvas.height);
    const rgba=calibrationDetectContext.getImageData(0,0,calibrationDetectCanvas.width,calibrationDetectCanvas.height).data;
    calibrationVisionPending=true;worker.postMessage({id:++calibrationVisionRequest,width:calibrationDetectCanvas.width,height:calibrationDetectCanvas.height,
      sourceWidth,sourceHeight,columns:Number(el<HTMLInputElement>('board-cols').value),rows:Number(el<HTMLInputElement>('board-rows').value),rgba},[rgba.buffer]);
  }catch(error){calibrationVisionPending=false;chessStatus.textContent=`Frame analysis unavailable: ${String(error)}.`;}
}
function drawCalibrationCorners():void {
  const observation=calibrationDetection;if(!observation)return;
  const sx=320/observation.width,sy=240/observation.height;
  ctx.save();ctx.strokeStyle='#39ff9b';ctx.fillStyle='#fff';ctx.lineWidth=1.2;
  for(let index=0;index<observation.corners.length;index++){
    const corner=observation.corners[index];
    const x=corner.x*sx,y=corner.y*sy;
    ctx.beginPath();ctx.arc(x,y,2.5,0,Math.PI*2);ctx.fill();
    const next=corner.u+1<observation.columns?observation.corners[index+1]:undefined;
    if(next){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(next.x*sx,next.y*sy);ctx.stroke();}
    const below=corner.v+1<observation.rows?observation.corners[index+observation.columns]:undefined;
    if(below){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(below.x*sx,below.y*sy);ctx.stroke();}
  }
  ctx.restore();
}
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
  autoCapture.disabled=!active || !calibrationVisionWorker;
  for(const id of ['board-cols','board-rows','board-square-mm'])el<HTMLInputElement>(id).disabled=active;
  captureButton.disabled=!active || !boardQuality.checked;
  wizardReset.disabled=wizardIndex<0;
  if(wizardIndex>=CALIBRATION_VIEWS.length){
    const diversity=assessCalibrationViewDiversity(capturedViewSignatures);
    const missing=[!diversity.hasPositionSpread?'horizontal and vertical position':null,!diversity.hasDistanceSpread?'distance/scale':null,!diversity.hasTiltSpread?'tilt/perspective':null].filter(Boolean);
    const metric= capturedViewSignatures.length>0&&capturedViewSignatures.every(view=>!!view.pose);
    wizardStep.textContent=diversity.sufficient
      ?`Nine views saved. ${metric?'Experimental planar pose translation and orientation estimates':'Image position, scale and perspective cues'} vary; review the images and offline-fit warnings before trusting calibration.`
      :`Nine views saved, but ${metric?'experimental planar pose estimate':'view'} diversity appears insufficient in ${missing.join(', ')}. Reposition horizontally and vertically, move closer/farther and tilt the board, then restart capture.`;
    const settings={columns:Number(el<HTMLInputElement>('board-cols').value),rows:Number(el<HTMLInputElement>('board-rows').value),squareMillimetres:Number(el<HTMLInputElement>('board-square-mm').value)};
    try{wizardCommand.value=calibrationCommand(settings,wizardSession);}catch{wizardCommand.value='';}
  }else wizardCommand.value='';
}

calibrationReportInput.onchange=async()=>{
  const file=calibrationReportInput.files?.[0];
  calibrationReportView.replaceChildren();
  if(!file){calibrationReportStatus.textContent='No calibration report loaded.';return;}
  if(file.size>1024*1024){calibrationReportStatus.textContent='Report exceeds the 1 MB local review limit.';return;}
  try{
    const report=readCalibrationErrorReport(JSON.parse(await file.text()));
    const statusText=report.kind==='held-out'
      ?`Held-out ${report.passed?'PASS':'FAIL'} · pooled RMS ${report.rmsPixels.toFixed(3)} px against ${report.thresholdPixels!.toFixed(3)} px threshold${report.maxViewThresholdPixels===null?'':` · worst-view limit ${report.maxViewThresholdPixels.toFixed(3)} px`}.`
      :`Calibration fit · RMS ${report.rmsPixels.toFixed(3)} px.`;
    const overlapText=report.sourceOverlapCheck==='verified'?'Source-frame overlap checked.':
      report.sourceOverlapCheck==='unavailable for legacy calibration profile'?'Source-frame overlap unverified (legacy profile).':'';
    calibrationReportStatus.textContent=`${statusText} Median ${report.medianRmsPixels.toFixed(3)} px · p95 ${report.p95RmsPixels.toFixed(3)} px · max ${report.maxRmsPixels.toFixed(3)} px · ${report.perViewRmsPixels.length} views. ${overlapText}`;
    const list=document.createElement('ol');list.setAttribute('aria-label','Per-view checkerboard reprojection RMS errors');
    const scale=Math.max(0.1,report.maxRmsPixels);
    for(const [index,error] of report.perViewRmsPixels.entries()){
      const row=document.createElement('li'),label=document.createElement('span'),bar=document.createElement('span');
      label.textContent=`View ${index+1}: ${error.toFixed(3)} px `;
      bar.setAttribute('aria-hidden','true');bar.style.display='inline-block';bar.style.height='0.7em';bar.style.marginInlineStart='0.5em';
      bar.style.width=`${Math.max(1,100*error/scale)}%`;bar.style.backgroundColor=(report.maxViewThresholdPixels??report.thresholdPixels)!==null&&error>(report.maxViewThresholdPixels??report.thresholdPixels)!?'#c84f4f':'#4c9b75';
      row.append(label,bar);list.append(row);
    }
    calibrationReportView.append(list);
    if(report.warnings.length){const warnings=document.createElement('ul');for(const message of report.warnings){const item=document.createElement('li');item.textContent=message;warnings.append(item);}calibrationReportView.append(warnings);}
  }catch(error){calibrationReportStatus.textContent=`Calibration report rejected: ${error instanceof Error?error.message:String(error)}`;}
};

function stop():void {
  generation++;
  replayActive=false;replayFrameDuration=1/30;lastReplayMediaTime=undefined;replayFramePending=false;replayControls.disabled=true;replayPlay.textContent='Play replay';
  stopCalibrationVision();
  pauseTiming();
  frozen=false;selected=[];pose=null;calibration=undefined;activeDeviceId='';refreshCalibrationProfiles();squareMarker=null;squarePose=null;squareObservations=[];lastSquareMs=-Infinity;squareDetectionMs=null;resetSquareFilters();performanceHistory.clear();lastPerformanceSampleAt=-Infinity;drawPerformanceCharts();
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
function reset():void { lastTime=-1; frames=0; losses=0; visible=false; processing=0; maxProcessing=0; timing=new WorkbenchTiming(); lastHandMs=-Infinity; handInferenceFrames=0; handResult=undefined; previousHands={};performanceHistory.clear();lastPerformanceSampleAt=-Infinity;drawPerformanceCharts(); }
function pauseTiming():void { timing.pause(performance.now());if(videoCallbackSupported && videoCallback){video.cancelVideoFrameCallback(videoCallback);videoCallback=0;} }
function startTiming():void {
  timing.start(performance.now());
  if(videoCallbackSupported && !videoCallback){
    const observe:VideoFrameRequestCallback=(_now,metadata)=>{
      videoCallback=0;timing.video(metadata.presentedFrames);
      if(replayActive && Number.isFinite(metadata.mediaTime)){
        if(lastReplayMediaTime!==undefined){const delta=metadata.mediaTime-lastReplayMediaTime;if(delta>=1/120&&delta<=0.2)replayFrameDuration=replayFrameDuration*0.35+delta*0.65;}
        lastReplayMediaTime=metadata.mediaTime;
      }
      videoCallback=video.requestVideoFrameCallback(observe);
    };
    videoCallback=video.requestVideoFrameCallback(observe);
  }
}
function formatReplayTime(seconds:number):string {if(!Number.isFinite(seconds)||seconds<0)return '0:00';const whole=Math.floor(seconds);return `${Math.floor(whole/60)}:${String(whole%60).padStart(2,'0')}`;}
function updateReplayControls():void {
  if(!replayActive)return;
  const duration=Number.isFinite(video.duration)?video.duration:0;
  replayTimeline.max=String(duration);replayTimeline.value=String(Math.min(duration,Math.max(0,video.currentTime||0)));
  replayTime.value=`${formatReplayTime(video.currentTime||0)} / ${formatReplayTime(duration)}`;
  replayPlay.textContent=video.paused?'Play replay':'Pause replay';
}
function renderReplayFrameOnce():void {replayFramePending=true;lastTime=-1;if(!animation)animation=requestAnimationFrame(tick);}
function metrics(includePoseHistory=false) { const rate=timing.snapshot(performance.now(),frames);const snapshot:Record<string,unknown>={frames,...rate,videoCallbackSupported,
  observedVideoFps:videoCallbackSupported?rate.observedVideoFps:null,missedVideoCallbacks:videoCallbackSupported?rate.missedVideoCallbacks:null,
  trackingLosses:losses, handModelReady:!!handModel, handInferenceFrames, handsDetected:handResult?.landmarks.length??0, meanDetectorMs:processing/Math.max(1,frames), maxDetectorMs:maxProcessing, detector:detector.metrics, manualPose:pose, checkerboardDetection:calibrationDetection??null, calibrationViews:capturedViewSignatures, calibrationViewDiversity:assessCalibrationViewDiversity(capturedViewSignatures), squareMarker, squarePose, smoothedSquarePose, squareObservations, smoothedSquarePoses, smoothedSquareTrackPoses, squareAxes, squareTrackAxes, squareTrackingMetrics:{...squareTracker.metrics}, squareDetectionMs,
  squareDetectorOptions:squareDetector.options};
  if(includePoseHistory){snapshot.poseHistory=poseHistory.snapshot();snapshot.performanceHistory=performanceHistory.snapshot();}return snapshot; }
function tick():void {
  animation=0;
  if(!frozen)timing.display();
  if(!frozen && video.readyState>=2 && (video.currentTime!==lastTime || replayFramePending)) {
    lastTime=video.currentTime; ctx.drawImage(video,0,0,320,240);
    const pixels=ctx.getImageData(0,0,320,240).data;
    sendCalibrationVisionFrame(performance.now());
    if(frames%3===0 && wizardIndex<0){try{const quality=analyzeCalibrationFrame(pixels,320,240);qualityStatus.textContent=`Frame check: edge sharpness ${quality.laplacianVariance.toFixed(1)}, brightness ${quality.meanLuminance.toFixed(0)}/255, clipped ${(quality.clippedFraction*100).toFixed(1)}%${quality.warnings.length?` · ${quality.warnings.join(' ')}`:' · no basic image-quality warning'}`;}catch{}}
    const points=detector.detectAll(pixels,2);
    const ms=detector.metrics.durationMs; processing+=ms; maxProcessing=Math.max(maxProcessing,ms); frames++;
    if(visible && !points.length) losses++; visible=points.length>0;
    if(squareToggle.checked && performance.now()-lastSquareMs>=200){
      lastSquareMs=performance.now();const markers=squareDetector.detectAll(pixels,2),tracks=squareTracker.update(markers,lastSquareMs);squareDetectionMs=performance.now()-lastSquareMs;
      squareObservations=tracks.map(track=>{
        const marker=track.marker;
        let candidate:PlanarPose | null=null;
        if(track.detected&&calibration && calibration.width===video.videoWidth && calibration.height===video.videoHeight){
          const sx=320/calibration.width,sy=240/calibration.height,h=0.036;
          const scaled={...calibration,width:320,height:240,fx:calibration.fx*sx,fy:calibration.fy*sy,cx:calibration.cx*sx,cy:calibration.cy*sy};
          const corners=[[-h,-h],[h,-h],[h,h],[-h,h]];
          candidate=estimatePlanarPose(scaled,marker.corners.map((point,i)=>({objectX:corners[i][0],objectY:corners[i][1],pixelX:point.x,pixelY:point.y})));
        }
        let filter=squarePoseFilters.get(track.trackId);if(!filter){filter=new PoseFilter();squarePoseFilters.set(track.trackId,filter);}
        const filteredPose=filter.update(candidate,marker.weaponId,lastSquareMs)??undefined;
        return {...track,pose:candidate,filteredPose};
      });
      smoothedSquarePoses={};smoothedSquareTrackPoses={};
      for(const id of squareIds){
        const matches=squareObservations.filter(observation=>observation.marker.weaponId===id);
        if(matches.length===1){const unique=matches[0];if(unique.filteredPose)smoothedSquarePoses[id]=unique.filteredPose;
          const confidence=unique.detected?Math.max(0.72,0.96-unique.marker.errors*0.12):0;
          poseHistory.push(id,poseDiagnosticSample(lastSquareMs,unique.detected,confidence,unique.pose,unique.filteredPose??null));}
        else if(matches.length===0)poseHistory.push(id,poseDiagnosticSample(lastSquareMs,false,0,null,null));
      }
      const liveTrackIds=new Set(squareObservations.map(observation=>observation.trackId));
      for(const id of squarePoseFilters.keys())if(!liveTrackIds.has(id))squarePoseFilters.delete(id);
      for(const observation of squareObservations)if(observation.filteredPose)smoothedSquareTrackPoses[observation.trackId]=observation.filteredPose;
      squareMarker=squareObservations.find(observation=>observation.detected)?.marker??null;
      squarePose=squareObservations.find(observation=>observation.detected)?.pose??null;
      const primaryTrack=squareObservations.find(observation=>observation.marker===squareMarker);
      smoothedSquarePose=primaryTrack?.filteredPose??null;
      updatePoseDiagnostics();
    }
    squareAxes={};squareTrackAxes={};
    if(squareToggle.checked)for(const observation of squareObservations){const {marker}=observation;
      ctx.strokeStyle='#e7a6ff';ctx.lineWidth=2;ctx.beginPath();marker.corners.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.stroke();
      ctx.fillStyle='#fff';ctx.font='12px sans-serif';ctx.fillText(`square ${marker.weaponId} · track ${observation.trackId}${observation.detected?'':' · held'}`,marker.corners[0].x,marker.corners[0].y-4);
      const filtered=observation.filteredPose;
      if(filtered && calibration && calibration.width===video.videoWidth && calibration.height===video.videoHeight){
        const sx=320/calibration.width,sy=240/calibration.height;
        const axes=projectPoseAxes({...calibration,width:320,height:240,fx:calibration.fx*sx,fy:calibration.fy*sy,cx:calibration.cx*sx,cy:calibration.cy*sy},filtered);
        if(axes){
          squareTrackAxes[observation.trackId]=axes;if(observation.detected)squareAxes[marker.weaponId]=axes;ctx.save();ctx.globalAlpha=filtered.held?0.4:1;ctx.lineWidth=2;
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
    drawCalibrationCorners();
    samplePerformance(performance.now());
    display.textContent=JSON.stringify(metrics(),null,2);
    replayFramePending=false;
  }
  if(!replayActive || !video.paused || replayFramePending)animation=requestAnimationFrame(tick);
}
async function play():Promise<void> { reset(); await video.play(); startTiming(); status.textContent='Processing frames locally.'; animation=requestAnimationFrame(tick); }
handToggle.onchange=async()=>{
  const request=++handGeneration;
  if(!handToggle.checked){handResult=undefined;previousHands={};handModel?.close();handModel=undefined;return;}
  handToggle.disabled=true;status.textContent='Loading hand tracking model…';
  try {
    const {FilesetResolver,HandLandmarker}=await import('@mediapipe/tasks-vision');
    const vision=await FilesetResolver.forVisionTasks(publicAssetUrl('mediapipe/wasm'));
    const options={runningMode:'VIDEO' as const,numHands:2,minHandDetectionConfidence:0.55,minHandPresenceConfidence:0.55,minTrackingConfidence:0.5};
    let model:HandLandmarker;
    try { model=await HandLandmarker.createFromOptions(vision,{...options,baseOptions:{modelAssetPath:publicAssetUrl('mediapipe/hand_landmarker.task'),delegate:'GPU'}}); }
    catch { model=await HandLandmarker.createFromOptions(vision,{...options,baseOptions:{modelAssetPath:publicAssetUrl('mediapipe/hand_landmarker.task'),delegate:'CPU'}}); }
    if(request!==handGeneration){model.close();return;}
    handModel=model;lastHandMs=-Infinity;status.textContent='Hand tracking ready.';
  } catch(e) { if(request===handGeneration){handToggle.checked=false;status.textContent=`Hand tracking unavailable: ${String(e)}`;} }
  finally { if(request===handGeneration)handToggle.disabled=false; }
};
function applySquareThresholds():boolean {
  const options=Object.fromEntries(Object.entries(squareThresholdInputs).map(([key,input])=>[key,Number(input.value)])) as unknown as SquareMarkerDetectorOptions;
  try {
    const replacement=new SquareMarkerDetector(320,240,options);
    squareDetector=replacement;squareMarker=null;squarePose=null;squareObservations=[];lastSquareMs=-Infinity;squareDetectionMs=null;
    resetSquareFilters(false);
    squareThresholdStatus.textContent='Thresholds applied. Tracking restarted; the active values are included in metrics export.';
    return true;
  } catch(error) {
    squareThresholdStatus.textContent=`Thresholds not applied: ${error instanceof Error?error.message:String(error)}`;
    return false;
  }
}
for(const [key,input] of Object.entries(squareThresholdInputs))input.value=String(DEFAULT_SQUARE_MARKER_OPTIONS[key as keyof SquareMarkerDetectorOptions]);
el<HTMLButtonElement>('square-apply-thresholds').onclick=()=>{applySquareThresholds();};
el<HTMLButtonElement>('square-reset-thresholds').onclick=()=>{
  for(const [key,input] of Object.entries(squareThresholdInputs))input.value=String(DEFAULT_SQUARE_MARKER_OPTIONS[key as keyof SquareMarkerDetectorOptions]);
  applySquareThresholds();
};
squareToggle.onchange=()=>{squareMarker=null;squarePose=null;squareObservations=[];lastSquareMs=-Infinity;squareDetectionMs=null;resetSquareFilters(false);};
el<HTMLButtonElement>('camera').onclick=async()=>{
  stop(); const request=generation; status.textContent='Requesting camera access…';
  try { const acquired=await navigator.mediaDevices.getUserMedia({video:true,audio:false});if(request!==generation){acquired.getTracks().forEach(track=>track.stop());return;} stream=acquired;video.srcObject=stream;await play();if(request===generation){record.disabled=typeof MediaRecorder==='undefined';wizardStart.disabled=false;wizardStep.textContent='Camera ready. Enter your board dimensions and measured square width, then start the guide.';captureStatus.textContent='Start the capture guide when the checkerboard is ready.';activeDeviceId=acquired.getVideoTracks()[0]?.getSettings().deviceId??'';try{calibration=loadCameraCalibration(localStorage,activeDeviceId,video.videoWidth,video.videoHeight)??undefined;}catch{calibration=undefined;}refreshCalibrationProfiles();if(calibration)poseStatus.textContent=`Saved calibration loaded: ${calibration.width} × ${calibration.height}.`; } }
  catch(e) { if(request===generation){stop();status.textContent=`Camera unavailable: ${e instanceof Error?e.message:String(e)}`;} }
};
el<HTMLButtonElement>('stop').onclick=()=>{ stop();status.textContent='Stopped.'; };
wizardStart.onclick=()=>{
  const settings={columns:Number(el<HTMLInputElement>('board-cols').value),rows:Number(el<HTMLInputElement>('board-rows').value),squareMillimetres:Number(el<HTMLInputElement>('board-square-mm').value)};
  if(!hasCalibrationVideoSource() || video.readyState<2){wizardStep.textContent='Start a camera or load a local replay before beginning the capture guide.';return;}
  if(!validBoardSettings(settings)){wizardStep.textContent='Enter 3–50 internal corners per side and a measured square width from 0.1–1000 mm.';return;}
  wizardIndex=0;wizardSession=Date.now().toString(36);capturedFingerprints=[];capturedViewSignatures=[];updateWizard();startCalibrationVision();captureStatus.textContent='Ready. Follow each view prompt, check image clarity, then save the frame.';
};
wizardReset.onclick=()=>{wizardIndex=-1;capturedFingerprints=[];capturedViewSignatures=[];stopCalibrationVision();updateWizard();chessStatus.textContent='Live checkerboard detector is not loaded.';captureStatus.textContent='Capture guide reset. Existing downloaded frames remain in your download folder.';};
boardQuality.onchange=()=>{captureButton.disabled=wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || !boardQuality.checked;};
function captureCalibrationFrame(automatic=false):void {
  if(!hasCalibrationVideoSource() || video.readyState<2 || video.videoWidth<=0 || video.videoHeight<=0){captureStatus.textContent='Start a camera or load a local replay before capturing.';return;}
  if(wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || (!automatic && !boardQuality.checked)){captureStatus.textContent='Start the guide and confirm the board is sharp and fully visible.';return;}
  const matchingIntrinsics=!!calibration && calibration.width===video.videoWidth && calibration.height===video.videoHeight;
  if(automatic && (automaticCapturePending || !autoCapture.checked || !calibrationDetection || calibrationDetection.corners.length!==Number(el<HTMLInputElement>('board-cols').value)*Number(el<HTMLInputElement>('board-rows').value) || stableCalibrationFrames<3 || calibrationDetection.quality.warnings.length || calibrationDetection.gridQuality.warnings.length || (matchingIntrinsics&&!calibrationDetection.pose))){return;}
  if(automatic)automaticCapturePending=true;
  const signature=calibrationDetection?calibrationViewSignature(calibrationDetection.corners,calibrationDetection.columns,calibrationDetection.rows,
    calibrationDetection.width,calibrationDetection.height,calibrationDetection.perspectiveScaleChange,calibrationDetection.pose?.pose):null;
  const request=generation, frame=document.createElement('canvas');frame.width=video.videoWidth;frame.height=video.videoHeight;
  const context=frame.getContext('2d');if(!context){automaticCapturePending=false;captureStatus.textContent='Frame capture is unavailable.';return;}
  try{
    context.drawImage(video,0,0);captureButton.disabled=true;
    const checkCanvas=document.createElement('canvas');checkCanvas.width=160;checkCanvas.height=120;
    const checkContext=checkCanvas.getContext('2d',{willReadFrequently:true});
    if(!checkContext){automaticCapturePending=false;captureButton.disabled=false;captureStatus.textContent='Could not inspect frame quality.';return;}
    checkContext.drawImage(frame,0,0,160,120);
    const scaledCorners=calibrationDetection?.corners.map(point=>({x:point.x*160/calibrationDetection!.width,y:point.y*120/calibrationDetection!.height}))??[];
    const quality=scaledCorners.length>=4
      ?analyzeCalibrationBoardFrame(checkContext.getImageData(0,0,160,120).data,160,120,scaledCorners)
      :analyzeCalibrationFrame(checkContext.getImageData(0,0,160,120).data,160,120);
    const duplicate=capturedFingerprints.some(previous=>fingerprintDistance(previous,quality.fingerprint)<=4) ||
      (!!signature && !isDistinctCalibrationView(signature,capturedViewSignatures));
    const gridWarnings=calibrationDetection?.gridQuality.warnings??[];
    if((quality.warnings.length || gridWarnings.length || duplicate) && !qualityOverride.checked){
      automaticCapturePending=false;
      captureButton.disabled=false;
      captureStatus.textContent=duplicate?'This view looks too similar to an earlier capture. Move or tilt the board, or use the manual override if the pose really changed.':`Frame quality needs review: ${[...gridWarnings,...quality.warnings].join(' ')} Capture anyway only if the board is clear. (Sharpness ${quality.laplacianVariance.toFixed(1)}, brightness ${quality.meanLuminance.toFixed(0)}/255.)`;
      return;
    }
    frame.toBlob(blob=>{
      if(request!==generation){automaticCapturePending=false;return;}
      automaticCapturePending=false;
      captureButton.disabled=wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || !boardQuality.checked;
      if(!blob){captureStatus.textContent='Could not encode the camera frame.';return;}
      const viewNumber=wizardIndex+1;
      capturedFingerprints.push(quality.fingerprint);
      if(signature)capturedViewSignatures.push(signature);
      const url=URL.createObjectURL(blob), link=document.createElement('a');link.href=url;link.download=`palmstrike-checkerboard-${wizardSession}-${String(viewNumber).padStart(2,'0')}.png`;link.click();captureCount++;
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      captureStatus.textContent=`View ${viewNumber} saved at ${frame.width} × ${frame.height}; checkerboard sharpness ${quality.laplacianVariance.toFixed(1)}, brightness ${quality.meanLuminance.toFixed(0)}/255, clipped ${(quality.clippedFraction*100).toFixed(1)}%. Move and tilt the board as prompted.`;
      wizardIndex++;updateWizard();
    },'image/png');
  }catch(error){automaticCapturePending=false;captureButton.disabled=wizardIndex<0 || wizardIndex>=CALIBRATION_VIEWS.length || !boardQuality.checked;captureStatus.textContent=`Frame capture failed: ${String(error)}`;}
}
captureButton.onclick=()=>captureCalibrationFrame();
el<HTMLInputElement>('calibration').onchange=async e=>{
  const input=e.currentTarget as HTMLInputElement, f=input.files?.[0]; calibration=undefined;pose=null;squarePose=null;squareObservations=[];resetSquareFilters();
  if(!f)return;
  const request=generation;
  try { const candidate=JSON.parse(await f.text()) as CameraCalibration;if(request!==generation)return;if(!candidate || !validCalibration(candidate)) throw new Error('invalid calibration fields');const assessment=assessCalibrationModel(candidate);if(!assessment.usable)throw new Error(assessment.warnings.join(' '));calibration=candidate;poseStatus.textContent=`Calibration loaded: ${candidate.width} × ${candidate.height}; distortion inverse checked at ${assessment.sampledPoints} image locations (max round-trip ${assessment.maxRoundTripErrorPx?.toFixed(3)??'n/a'} px).`; }
  catch(error){if(request===generation)poseStatus.textContent=`Calibration rejected: ${String(error)}`;}
};
el<HTMLButtonElement>('save-calibration').onclick=()=>{
  if(!stream || !activeDeviceId || !calibration || calibration.width!==video.videoWidth || calibration.height!==video.videoHeight){poseStatus.textContent='Start a camera and load calibration for its exact resolution first.';return;}
  try{poseStatus.textContent=saveCameraCalibration(localStorage,activeDeviceId,calibration)?'Calibration saved locally for this camera and resolution.':'Could not save calibration.';refreshCalibrationProfiles();}catch{poseStatus.textContent='Local storage is unavailable.';}
};
el<HTMLButtonElement>('reset-calibration').onclick=()=>{
  if(!stream || !activeDeviceId){poseStatus.textContent='Start a camera to reset its saved calibration.';return;}
  try{const ok=resetCameraCalibration(localStorage,activeDeviceId,video.videoWidth,video.videoHeight);if(ok){calibration=undefined;pose=null;squarePose=null;squareObservations=[];resetSquareFilters();}poseStatus.textContent=ok?'Saved camera calibration removed.':'Could not remove calibration.';refreshCalibrationProfiles();}catch{poseStatus.textContent='Local storage is unavailable.';}
};
loadProfileButton.onclick=()=>{
  if(!activeDeviceId){poseStatus.textContent='Start a camera before loading one of its saved profiles.';return;}
  try {
    const [width,height]=calibrationProfiles.value.split('x').map(Number);
    const profile=listCameraCalibrations(localStorage,activeDeviceId).find(item=>item.width===width&&item.height===height);
    if(!profile){poseStatus.textContent='Selected calibration profile is unavailable or invalid.';refreshCalibrationProfiles();return;}
    calibration=profile.calibration;pose=null;squarePose=null;squareObservations=[];resetSquareFilters();
    const matches=video.videoWidth===width&&video.videoHeight===height;
    poseStatus.textContent=`Loaded ${width} × ${height} calibration${matches?' for the active camera resolution':'; pose estimation is inactive until the camera uses this exact resolution'}.`;
  }catch{poseStatus.textContent='Local storage is unavailable; the camera profile could not be loaded.';}
};
deleteProfileButton.onclick=()=>{
  if(!activeDeviceId){poseStatus.textContent='Start a camera before deleting one of its saved profiles.';return;}
  try {
    const [width,height]=calibrationProfiles.value.split('x').map(Number);
    const ok=resetCameraCalibration(localStorage,activeDeviceId,width,height);
    if(ok&&calibration?.width===width&&calibration.height===height){calibration=undefined;pose=null;squarePose=null;squareObservations=[];resetSquareFilters();}
    poseStatus.textContent=ok?`Removed saved ${width} × ${height} camera profile.`:'Could not remove the selected camera profile.';refreshCalibrationProfiles();
  }catch{poseStatus.textContent='Local storage is unavailable; the camera profile could not be deleted.';}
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
file.onchange=async()=>{ const selected=file.files?.[0];if(!selected)return;stop();replayActive=true;sourceUrl=URL.createObjectURL(selected);video.src=sourceUrl;video.loop=false;try{await play();replayControls.disabled=false;wizardStart.disabled=false;record.disabled=true;wizardStep.textContent='Replay ready. Pause or seek to a clear checkerboard view, then start the local capture guide.';captureStatus.textContent='Captured frames are downloaded locally from the selected replay.';updateReplayControls();}catch(e){replayActive=false;replayControls.disabled=true;wizardStart.disabled=true;status.textContent=`Cannot play video: ${String(e)}`;} };
video.addEventListener('loadedmetadata',updateReplayControls);
video.addEventListener('timeupdate',updateReplayControls);
video.addEventListener('play',updateReplayControls);
video.addEventListener('pause',()=>{if(replayActive){pauseTiming();if(!replayFramePending){cancelAnimationFrame(animation);animation=0;}}updateReplayControls();});
video.addEventListener('ended',()=>{pauseTiming();cancelAnimationFrame(animation);updateReplayControls();status.textContent='Replay finished.';display.textContent=JSON.stringify(metrics(),null,2);});
replayPlay.onclick=()=>{if(!replayActive)return;if(video.paused){void video.play().then(()=>{startTiming();animation=requestAnimationFrame(tick);}).catch(error=>status.textContent=`Replay could not resume: ${String(error)}`);}else video.pause();};
replayTimeline.addEventListener('input',()=>{if(!replayActive)return;video.pause();const time=Number(replayTimeline.value);if(Number.isFinite(time))video.currentTime=time;renderReplayFrameOnce();updateReplayControls();});
replaySpeed.onchange=()=>{if(replayActive)video.playbackRate=Math.max(0.25,Math.min(2,Number(replaySpeed.value)||1));};
function stepReplay(direction:-1|1):void {if(!replayActive)return;video.pause();const frame=videoCallbackSupported?replayFrameDuration:1/30;video.currentTime=Math.max(0,Math.min(video.duration||0,video.currentTime+direction*frame));renderReplayFrameOnce();updateReplayControls();}
el<HTMLButtonElement>('replay-back').onclick=()=>stepReplay(-1);
el<HTMLButtonElement>('replay-forward').onclick=()=>stepReplay(1);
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
el<HTMLButtonElement>('export').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(metrics(true),null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='palmstrike-camera-metrics.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
trackingFixtureFile.onchange=()=>{trackingReport=undefined;trackingReportEl.textContent='';trackingExport.disabled=true;trackingRun.disabled=!trackingFixtureFile.files?.[0];trackingStatus.textContent=trackingFixtureFile.files?.[0]?'Ready to evaluate the local annotation fixture.':'Choose an annotated replay file to begin.';};
trackingRun.onclick=async()=>{
  const selected=trackingFixtureFile.files?.[0];if(!selected)return;
  trackingRun.disabled=true;
  try{
    if(selected.size>64*1024*1024)throw new Error('Fixture exceeds the 64 MiB local size limit.');
    const radius=Number(trackingRadius.value),result=evaluateTrackingFixture(JSON.parse(await selected.text()),radius);
    trackingReport=result;trackingReportEl.textContent=JSON.stringify(result,null,2);trackingExport.disabled=false;
    trackingStatus.textContent=`Evaluated ${result.frames} frames · recall ${result.recall===null?'n/a':`${(result.recall*100).toFixed(1)}%`} · false positives ${result.falsePositive} · track-ID switches ${result.identitySwitches} · two-target swap events ${result.identitySwapEvents} · reacquisitions ${result.reacquisitions} · source-index gaps ${result.sourceFrameGaps} across ${result.sourceGapEvents} discontinuities.`;
  }catch(error){trackingReport=undefined;trackingReportEl.textContent='';trackingExport.disabled=true;trackingStatus.textContent=`Replay evaluation failed: ${error instanceof Error?error.message:String(error)}`;}
  finally{trackingRun.disabled=false;}
};
trackingExport.onclick=()=>{if(!trackingReport)return;const url=URL.createObjectURL(new Blob([JSON.stringify(trackingReport,null,2)],{type:'application/json'}));const anchor=document.createElement('a');anchor.href=url;anchor.download='palmstrike-tracking-benchmark.json';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
window.addEventListener('pagehide',()=>{stop();handGeneration++;handModel?.close();handModel=undefined;if(downloadUrl)URL.revokeObjectURL(downloadUrl);});
