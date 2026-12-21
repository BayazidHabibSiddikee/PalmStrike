import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessCalibrationViewDiversity, calibrationViewSignature, isDistinctCalibrationView, type CalibrationViewSignature } from '../src/input/calibrationViewDiversity.ts';

function board(x:number,y:number,side:number,perspective:number,angle=0):CalibrationViewSignature {
  return {centerX:x,centerY:y,areaFraction:side*side,rotationRadians:angle,perspectiveScaleChange:perspective};
}

test('checkerboard view signatures reject duplicate poses and accept position, scale, tilt and rotation changes',()=>{
  const first=board(0.5,0.5,0.25,0);
  assert.equal(isDistinctCalibrationView(first,[]),true);
  assert.equal(isDistinctCalibrationView({...first},[first]),false);
  assert.equal(isDistinctCalibrationView(board(0.52,0.5,0.25,0),[first]),false);
  assert.equal(isDistinctCalibrationView(board(0.5,0.5,0.32,0),[first]),true);
  assert.equal(isDistinctCalibrationView(board(0.5,0.5,0.25,8),[first]),true);
  assert.equal(isDistinctCalibrationView(board(0.5,0.5,0.25,0,Math.PI/12),[first]),true);
});

test('view diversity assessment requires position, scale and perspective tilt cues',()=>{
  const insufficient=assessCalibrationViewDiversity([board(0.4,0.5,0.2,0),board(0.6,0.5,0.2,0)]);
  assert.equal(insufficient.hasPositionSpread,false,'horizontal-only movement must not count as two-axis coverage');
  assert.equal(insufficient.hasDistanceSpread,false);
  assert.equal(insufficient.hasTiltSpread,false);
  assert.equal(insufficient.sufficient,false);
  const sufficient=assessCalibrationViewDiversity([
    board(0.35,0.35,0.15,0),board(0.65,0.65,0.32,12),board(0.5,0.5,0.22,22),
  ]);
  assert.equal(sufficient.sufficient,true);
});

test('detected corner grid yields a bounded normalized board signature',()=>{
  const corners=Array.from({length:54},(_,index)=>({u:index%9,v:Math.floor(index/9),x:30+(index%9)*20,y:25+Math.floor(index/9)*21}));
  const signature=calibrationViewSignature(corners,9,6,320,240,4);
  assert.ok(signature);
  assert.ok(signature.centerX>0.3 && signature.centerX<0.4);
  assert.ok(signature.centerY>0.3 && signature.centerY<0.35);
  assert.ok(signature.areaFraction>0.2 && signature.areaFraction<0.5);
  assert.equal(calibrationViewSignature(corners.slice(1),9,6,320,240,4),null);
});

test('matching intrinsics use metric translation and rotation for duplicate and diversity checks',()=>{
  const corners=Array.from({length:54},(_,index)=>({u:index%9,v:Math.floor(index/9),x:30+(index%9)*20,y:25+Math.floor(index/9)*21}));
  const pose=(x:number,y:number,z:number,tilt:number)=>({translation:[x,y,z] as [number,number,number],rotationColumns:[
    [Math.cos(tilt),0,-Math.sin(tilt)],[0,1,0],[Math.sin(tilt),0,Math.cos(tilt)],
  ] as [[number,number,number],[number,number,number],[number,number,number]]});
  const first=calibrationViewSignature(corners,9,6,320,240,0,pose(0,0,0.8,0));
  const repeated=calibrationViewSignature(corners,9,6,320,240,0,pose(0.001,0.001,0.805,0.01));
  const changed=calibrationViewSignature(corners,9,6,320,240,0,pose(0.15,0.15,1.25,0.36));
  assert.ok(first&&repeated&&changed);
  assert.equal(isDistinctCalibrationView(repeated,[first]),false,'small calibrated pose noise is not a new board view');
  assert.equal(isDistinctCalibrationView(changed,[first]),true,'metric translation, distance and tilt establish a distinct view even with identical image proxies');
  const assessment=assessCalibrationViewDiversity([first,changed,calibrationViewSignature(corners,9,6,320,240,0,pose(-0.15,-0.15,0.65,-0.3))!]);
  assert.equal(assessment.sufficient,true);
  assert.ok(assessment.scaleRangeRatio>1.8);
});

test('calibration diversity does not accept a one-axis metric sweep',()=>{
  const pose=(x:number,z:number,tilt:number)=>({translation:[x,0,z] as [number,number,number],rotationColumns:[
    [Math.cos(tilt),0,-Math.sin(tilt)],[0,1,0],[Math.sin(tilt),0,Math.cos(tilt)],
  ] as [[number,number,number],[number,number,number],[number,number,number]]});
  const corners=Array.from({length:54},(_,index)=>({u:index%9,v:Math.floor(index/9),x:30+(index%9)*20,y:25+Math.floor(index/9)*21}));
  const views=[-0.18,0,0.18].map((x,index)=>calibrationViewSignature(corners,9,6,320,240,0,pose(x,0.7+index*0.2,(index-1)*0.2))!);
  const result=assessCalibrationViewDiversity(views);
  assert.ok(result.positionSpanX>=0.12);
  assert.equal(result.positionSpanY,0);
  assert.equal(result.hasPositionSpread,false);
  assert.equal(result.sufficient,false);
});
