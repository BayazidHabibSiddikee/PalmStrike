import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectCameraPoint } from '../src/input/cameraCalibration.ts';
import { estimateCheckerboardPose } from '../src/input/checkerboardPose.ts';

const calibration={width:640,height:480,fx:600,fy:610,cx:320,cy:240,k1:-0.12,k2:0.03,p1:0.001,p2:-0.002,k3:0};

test('checkerboard pose uses a spread grid sample and reports metric pose and reprojection',()=>{
  const angle=0.42, corners=[];
  for(let v=0;v<6;v++)for(let u=0;u<9;u++){
    const x=u*0.025,y=v*0.025;
    const projected=projectCameraPoint(calibration,-0.09+Math.cos(angle)*x,-0.055+y,0.82-Math.sin(angle)*x)!;
    corners.push({u,v,x:projected.x,y:projected.y});
  }
  const result=estimateCheckerboardPose(calibration,corners,9,6,25,640,480,640,480);
  assert.ok(result);
  assert.ok(Math.abs(result.pose.translation[2]-0.82)<0.001);
  assert.ok(result.tiltDegrees>20 && result.tiltDegrees<30);
  assert.ok(result.pose.reprojectionErrorPx<0.01);
  assert.equal(result.pose.totalCount,9);
});

test('checkerboard pose rejects a resolution mismatch and incomplete detector grid',()=>{
  assert.equal(estimateCheckerboardPose(calibration,[],9,6,25,1280,960,640,480),null);
  const corners=Array.from({length:54},(_,index)=>({u:index%9,v:Math.floor(index/9),x:index,y:index}));
  corners.pop();
  assert.equal(estimateCheckerboardPose(calibration,corners,9,6,25,640,480,640,480),null);
});
