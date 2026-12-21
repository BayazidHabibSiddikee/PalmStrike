import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectCameraPoint } from '../src/input/cameraCalibration.ts';
import { estimatePlanarPose } from '../src/input/planarPose.ts';

const c={width:640,height:480,fx:600,fy:610,cx:320,cy:240,k1:-0.12,k2:0.03,p1:0.001,p2:-0.002,k3:0};
test('recovers a tilted metric plane from distorted camera observations', () => {
  const angle=0.4, cos=Math.cos(angle), sin=Math.sin(angle);
  const points=[[-0.05,-0.05],[0.05,-0.05],[0.05,0.05],[-0.05,0.05],[0,0]].map(([x,y])=>{
    const p=projectCameraPoint(c,0.1+cos*x,-0.03+y,0.7-sin*x)!;
    return {objectX:x,objectY:y,pixelX:p.x,pixelY:p.y};
  });
  const pose=estimatePlanarPose(c,points);
  assert.ok(pose);
  assert.ok(Math.abs(pose.translation[2]-0.7)<0.001);
  assert.ok(Math.abs(pose.rotationColumns[0][2]+sin)<0.001);
  assert.ok(pose.reprojectionErrorPx<0.01);
  points[4].pixelX+=30;
  assert.equal(estimatePlanarPose(c,points),null);
});
test('rejects collinear marker correspondences',()=>{
  const points=[0,1,2,3].map(x=>({objectX:x,objectY:0,pixelX:320+x*10,pixelY:240}));
  assert.equal(estimatePlanarPose(c,points),null);
});
