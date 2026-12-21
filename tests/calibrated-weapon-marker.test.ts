import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalibratedWeaponMarkerTracker } from '../src/input/calibratedWeaponMarker.ts';
import type { MarkerWeaponId } from '../src/input/weaponMarker.ts';

function squareFrame(id:MarkerWeaponId):Uint8ClampedArray {
  return multiSquareFrame([{id,x:160,y:120,size:120}]);
}

function multiSquareFrame(markers:Array<{id:MarkerWeaponId;x:number;y:number;size?:number}>):Uint8ClampedArray {
  const rgba=new Uint8ClampedArray(320*240*4);for(let i=0;i<rgba.length;i+=4){rgba[i]=rgba[i+1]=rgba[i+2]=235;rgba[i+3]=255;}
  for(const marker of markers){
    const bits=marker.id==='chevalier_sword'?[0,1,7,9,14]:[0,2,5,11,13,15],size=marker.size??90;
    const left=marker.x-size/2,top=marker.y-size/2,cell=size/6;
    for(let cy=0;cy<6;cy++)for(let cx=0;cx<6;cx++)if(cx===0||cx===5||cy===0||cy===5||bits.includes((cy-1)*4+cx-1)){
      for(let y=Math.max(0,Math.floor(top+cy*cell));y<Math.min(240,Math.ceil(top+(cy+1)*cell));y++)
        for(let x=Math.max(0,Math.floor(left+cx*cell));x<Math.min(320,Math.ceil(left+(cx+1)*cell));x++){
          const i=(y*320+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=20;
        }
    }
  }
  return rgba;
}

const calibration={width:320,height:240,fx:600,fy:600,cx:160,cy:120,k1:0,k2:0,p1:0,p2:0,k3:0};

test('square weapon marker attaches calibrated metric pose and filtered loss state',()=>{
  const tracker=new CalibratedWeaponMarkerTracker();tracker.setCalibration(calibration);
  const image=squareFrame('chevalier_sword');
  const found=tracker.detectAll(image,320,240,100);
  assert.equal(found.length,1);assert.equal(found[0].weaponId,'chevalier_sword');
  assert.ok(found[0].pose);assert.ok(Math.abs(found[0].pose!.cameraPosition[2]-0.36)<0.02);
  assert.ok(found[0].pose!.reprojectionErrorPx<3);assert.equal(found[0].pose!.held,false);
  const held=tracker.detectAll(new Uint8ClampedArray(image.length),320,240,180);
  assert.equal(held.length,1);assert.equal(held[0].pose?.held,true);assert.ok(held[0].pose!.ageMs>0);
  assert.equal(tracker.detectAll(new Uint8ClampedArray(image.length),320,240,500).length,0);
});

test('square weapon identity remains usable without intrinsics and rejects a mismatched calibration resolution',()=>{
  const image=squareFrame('soulsucker_sword'),tracker=new CalibratedWeaponMarkerTracker();
  assert.equal(tracker.detectAll(image,320,240,100)[0]?.weaponId,'soulsucker_sword');
  assert.equal(tracker.detectAll(image,320,240,200)[0]?.pose,undefined);
  tracker.setCalibration({...calibration,width:640,height:480});
  const found=tracker.detectAll(image,320,240,300);
  assert.equal(found[0]?.weaponId,'soulsucker_sword');assert.equal(found[0]?.pose,undefined);
});

test('calibrated gameplay returns separate stable poses for two copies of one weapon ID',()=>{
  const tracker=new CalibratedWeaponMarkerTracker();tracker.setCalibration(calibration);
  const frame=(left:number,right:number)=>multiSquareFrame([
    {id:'chevalier_sword',x:left,y:65,size:90},{id:'chevalier_sword',x:right,y:175,size:90},
  ]);
  const initial=tracker.detectAll(frame(80,240),320,240,0);
  assert.equal(initial.length,2);assert.ok(initial.every(point=>point.pose));
  const upper=initial.find(point=>point.y<0.5)!,lower=initial.find(point=>point.y>0.5)!;
  assert.notEqual(upper.trackId,lower.trackId);
  const crossed=tracker.detectAll(frame(130,190),320,240,100);
  assert.equal(crossed.length,2);
  assert.equal(crossed.find(point=>point.trackId===upper.trackId)?.weaponId,'chevalier_sword');
  assert.equal(crossed.find(point=>point.trackId===lower.trackId)?.weaponId,'chevalier_sword');
  const hidden=tracker.detectAll(new Uint8ClampedArray(320*240*4),320,240,170);
  assert.equal(hidden.length,2);assert.ok(hidden.every(point=>point.pose?.held));
});
