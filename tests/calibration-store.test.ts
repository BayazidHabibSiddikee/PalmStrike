import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCameraCalibration, resetCameraCalibration, saveCameraCalibration } from '../src/input/calibrationStore.ts';

const c={width:640,height:480,fx:600,fy:610,cx:320,cy:240,k1:-0.1,k2:0,p1:0,p2:0,k3:0};
test('calibration is isolated by camera and capture resolution and can be reset',()=>{
  const values=new Map<string,string>();
  const storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);},removeItem:(k:string)=>{values.delete(k);}};
  assert.equal(saveCameraCalibration(storage,'camera-a',c),true);
  assert.deepEqual(loadCameraCalibration(storage,'camera-a',640,480),c);
  assert.equal(loadCameraCalibration(storage,'camera-b',640,480),null);
  assert.equal(loadCameraCalibration(storage,'camera-a',320,240),null);
  assert.equal(saveCameraCalibration(storage,'',c),false);
  assert.equal(resetCameraCalibration(storage,'camera-a',640,480),true);
  assert.equal(loadCameraCalibration(storage,'camera-a',640,480),null);
});
test('unavailable or corrupted storage does not crash calibration',()=>{
  const unavailable={getItem:()=>{throw Error('denied');},setItem:()=>{throw Error('denied');},removeItem:()=>{throw Error('denied');}};
  assert.equal(saveCameraCalibration(unavailable,'camera',c),false);
  assert.equal(loadCameraCalibration(unavailable,'camera',640,480),null);
  assert.equal(resetCameraCalibration(unavailable,'camera',640,480),false);
  assert.equal(loadCameraCalibration({...unavailable,getItem:()=>'{invalid'},'camera',640,480),null);
});
