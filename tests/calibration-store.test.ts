import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listCameraCalibrations, loadCameraCalibration, resetCameraCalibration, saveCameraCalibration } from '../src/input/calibrationStore.ts';

const c={width:640,height:480,fx:600,fy:610,cx:320,cy:240,k1:-0.1,k2:0,p1:0,p2:0,k3:0};
function memoryStorage(values=new Map<string,string>()) { return {get length(){return values.size;},key:(i:number)=>[...values.keys()][i]??null,
  getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);},removeItem:(k:string)=>{values.delete(k);}}; }
test('calibration is isolated by camera and capture resolution and can be reset',()=>{
  const values=new Map<string,string>();
  const storage=memoryStorage(values);
  assert.equal(saveCameraCalibration(storage,'camera-a',c),true);
  assert.deepEqual(loadCameraCalibration(storage,'camera-a',640,480),c);
  assert.equal(loadCameraCalibration(storage,'camera-b',640,480),null);
  assert.equal(loadCameraCalibration(storage,'camera-a',320,240),null);
  assert.equal(saveCameraCalibration(storage,'',c),false);
  assert.equal(resetCameraCalibration(storage,'camera-a',640,480),true);
  assert.equal(loadCameraCalibration(storage,'camera-a',640,480),null);
});
test('camera calibration profiles list valid resolutions for only the selected camera',()=>{
  const values=new Map<string,string>(),storage=memoryStorage(values);
  assert.equal(saveCameraCalibration(storage,'camera/a',c),true);
  const lower={...c,width:320,height:240,fx:300,fy:305,cx:160,cy:120};
  assert.equal(saveCameraCalibration(storage,'camera/a',lower),true);
  assert.equal(saveCameraCalibration(storage,'camera/b',c),true);
  values.set('palmstrike.camera-calibration.v1:camera%2Fa:800x600','{bad json');
  values.set('palmstrike.camera-calibration.v1:camera%2Fa:800x600x',JSON.stringify({...c,width:800,height:600}));
  assert.deepEqual(listCameraCalibrations(storage,'camera/a').map(profile=>[profile.width,profile.height]),[[320,240],[640,480]]);
  assert.deepEqual(listCameraCalibrations(storage,'camera/b').map(profile=>[profile.width,profile.height]),[[640,480]]);
});
test('unavailable or corrupted storage does not crash calibration',()=>{
  const unavailable={length:0,key:()=>null,getItem:()=>{throw Error('denied');},setItem:()=>{throw Error('denied');},removeItem:()=>{throw Error('denied');}};
  assert.equal(saveCameraCalibration(unavailable,'camera',c),false);
  assert.equal(loadCameraCalibration(unavailable,'camera',640,480),null);
  assert.equal(resetCameraCalibration(unavailable,'camera',640,480),false);
  assert.equal(loadCameraCalibration({...unavailable,getItem:()=>'{invalid'},'camera',640,480),null);
});
test('unusable distortion profiles cannot be saved or loaded from legacy storage',()=>{
  const values=new Map<string,string>(),storage=memoryStorage(values);
  const bad={...c,fx:1,fy:1,cx:4000};
  assert.equal(saveCameraCalibration(storage,'camera',bad),false);
  values.set('palmstrike.camera-calibration.v1:camera:640x480',JSON.stringify(bad));
  assert.equal(loadCameraCalibration(storage,'camera',640,480),null);
  assert.deepEqual(listCameraCalibrations(storage,'camera'),[]);
});
