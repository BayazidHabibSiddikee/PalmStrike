import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CalibratedWeaponMarkerTracker } from '../src/input/calibratedWeaponMarker.ts';
import type { MarkerWeaponId } from '../src/input/weaponMarker.ts';

function squareFrame(id:MarkerWeaponId):Uint8ClampedArray {
  const rgba=new Uint8ClampedArray(320*240*4),bits=id==='chevalier_sword'?[0,1,7,9,14]:[0,2,5,11,13,15];
  for(let y=0;y<240;y++)for(let x=0;x<320;x++){
    const u=(x-100)/120,v=(y-60)/120,cx=Math.floor(u*6),cy=Math.floor(v*6);
    const dark=cx>=0&&cx<6&&cy>=0&&cy<6&&(cx===0||cx===5||cy===0||cy===5||bits.includes((cy-1)*4+cx-1));
    const i=(y*320+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=dark?20:235;rgba[i+3]=255;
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
