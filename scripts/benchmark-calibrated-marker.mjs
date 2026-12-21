import { CalibratedWeaponMarkerTracker } from '../src/input/calibratedWeaponMarker.ts';

function drawCode(frame,id,left,top,size){
  const bits=id==='chevalier_sword'?[0,1,7,9,14]:[0,2,5,11,13,15],cell=size/6;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const col=Math.floor(x/cell),row=Math.floor(y/cell);
    const dark=col===0||col===5||row===0||row===5||bits.includes((row-1)*4+col-1);
    const offset=((top+y)*320+left+x)*4,value=dark?20:235;
    frame[offset]=frame[offset+1]=frame[offset+2]=value;frame[offset+3]=255;
  }
}
function makeFrame(two){
  const frame=new Uint8ClampedArray(320*240*4);
  for(let i=0;i<frame.length;i+=4)frame[i]=frame[i+1]=frame[i+2]=235,frame[i+3]=255;
  drawCode(frame,'chevalier_sword',two?35:100,two?80:60,two?80:120);
  if(two)drawCode(frame,'soulsucker_sword',205,80,80);
  return frame;
}
const calibration={width:320,height:240,fx:600,fy:600,cx:160,cy:120,k1:0,k2:0,p1:0,p2:0,k3:0};
function measure(two){
  const frame=makeFrame(two),tracker=new CalibratedWeaponMarkerTracker();tracker.setCalibration(calibration);
  const samples=[];
  for(let i=0;i<250;i++){
    const started=performance.now();tracker.detectAll(frame,320,240,started+i*50);
    if(i>=50)samples.push(performance.now()-started);
  }
  samples.sort((a,b)=>a-b);
  return {detections:two?2:1,medianMs:+samples[Math.floor(samples.length*0.5)].toFixed(3),p95Ms:+samples[Math.floor(samples.length*0.95)].toFixed(3)};
}
console.log(JSON.stringify({resolution:'320x240',runs:200,oneMarker:measure(false),twoMarkers:measure(true)},null,2));
