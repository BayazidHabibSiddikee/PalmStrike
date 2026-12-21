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

test('four-corner marker pose requires a convex, non-degenerate correspondence perimeter',()=>{
  const object=[[-0.04,-0.04],[0.04,-0.04],[0.04,0.04],[-0.04,0.04]];
  const points=object.map(([x,y])=>{
    const pixel=projectCameraPoint(c,0.08+x,-0.02+y,0.75)!;
    return {objectX:x,objectY:y,pixelX:pixel.x,pixelY:pixel.y};
  });
  const valid=estimatePlanarPose(c,points);
  assert.ok(valid);
  assert.equal(valid.inlierCount,4);
  assert.equal(valid.totalCount,4);
  // A crossed image order can still be fit exactly by an unconstrained homography.
  const crossed=points.map((point,index)=>index===1?{...point,pixelX:points[2].pixelX,pixelY:points[2].pixelY}:index===2?{...point,pixelX:points[1].pixelX,pixelY:points[1].pixelY}:point);
  assert.equal(estimatePlanarPose(c,crossed),null);
  const nearlyFlat=points.map((point,index)=>index===3?{...point,pixelY:points[0].pixelY+0.001}:point);
  assert.equal(estimatePlanarPose(c,nearlyFlat),null);
});

test('scaled QR pose fit remains stable for small and large metric planes',()=>{
  for(const half of [0.0002,0.45]){
    const angle=0.31,points=[[-half,-half],[-half,half],[0,0],[half,-half],[half,half]].map(([x,y])=>{
      const projected=projectCameraPoint(c,0.08+Math.cos(angle)*x,-0.04+y,0.9-Math.sin(angle)*x)!;
      return {objectX:x,objectY:y,pixelX:projected.x,pixelY:projected.y};
    });
    const pose=estimatePlanarPose(c,points,0.001);
    assert.ok(pose,`pose should fit at half-size ${half}`);
    assert.ok(Math.abs(pose.translation[0]-0.08)<1e-5);
    assert.ok(Math.abs(pose.translation[1]+0.04)<1e-5);
    assert.ok(Math.abs(pose.translation[2]-0.9)<1e-5);
    assert.ok(Math.abs(pose.rotationColumns[0][2]+Math.sin(angle))<1e-5);
    assert.ok(pose.reprojectionErrorPx<0.002,`reprojection ${pose.reprojectionErrorPx} at half-size ${half}`);
  }
});

test('rejects nearly collinear correspondences as numerically rank deficient',()=>{
  const points=[0,1,2,3,4,5].map(x=>{
    const y=(x%2)*1e-12,p=projectCameraPoint(c,x*0.08,y,0.8)!;
    return {objectX:x*0.08,objectY:y,pixelX:p.x,pixelY:p.y};
  });
  assert.equal(estimatePlanarPose(c,points),null);
});

test('bounded consensus recovers one bad correspondence and rejects excessive corruption',()=>{
  const points=[[-0.06,-0.06],[0,-0.06],[0.06,-0.06],[-0.06,0.06],[0,0.06],[0.06,0.06],[0,0]].map(([x,y])=>{
    const p=projectCameraPoint(c,0.08+Math.cos(0.3)*x,-0.02+y,0.8-Math.sin(0.3)*x)!;
    return {objectX:x,objectY:y,pixelX:p.x,pixelY:p.y};
  });
  points[2].pixelX+=45;
  const result=estimatePlanarPose(c,points);
  assert.ok(result);
  assert.equal(result.inlierCount,6); assert.equal(result.totalCount,7);
  assert.ok(Math.abs(result.translation[2]-0.8)<0.001);
  assert.equal(estimatePlanarPose(c,[...points.slice(0,6),points[0]]),null);
  points[4].pixelY+=40;
  assert.equal(estimatePlanarPose(c,points),null);
  assert.equal(estimatePlanarPose(c,[...points,...points]),null);
});
