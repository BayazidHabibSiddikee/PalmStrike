import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectPosePreview } from '../src/input/posePreview.ts';

const identity={cameraPosition:[0,0,1] as [number,number,number],cameraQuaternion:[0,0,0,1] as [number,number,number,number]};
const near=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);

test('metric preview projects camera depth and marker-plane scale into an oblique 3D view',()=>{
  const geometry=projectPosePreview(identity,720,260)!;
  assert.ok(geometry);
  near(geometry.corners[0].y,geometry.corners[1].y);
  near(geometry.corners[1].x,geometry.corners[2].x);
  assert.ok(geometry.center.x<720*0.78&&geometry.center.y<260*0.8,'forward camera depth recedes up-left');
  assert.ok(geometry.axes.x.x>geometry.center.x,'marker-local X projects right');
  assert.ok(geometry.axes.y.y>geometry.center.y,'marker-local Y projects down');
  assert.ok(geometry.axes.z.x<geometry.center.x&&geometry.axes.z.y<geometry.center.y,'marker normal projects along camera depth');
});

test('preview preserves quaternion orientation and metric translation changes',()=>{
  const identityGeometry=projectPosePreview(identity,720,260)!;
  const half=Math.sin(Math.PI/4),quarterTurn=projectPosePreview({...identity,cameraQuaternion:[0,0,half,half]},720,260)!;
  near(quarterTurn.axes.x.x,identityGeometry.center.x);
  assert.ok(quarterTurn.axes.x.y>quarterTurn.center.y,'90-degree rotation moves local X to camera-down');
  const farther=projectPosePreview({...identity,cameraPosition:[0,0,1.5]},720,260)!;
  assert.ok(farther.center.x<identityGeometry.center.x&&farther.center.y<identityGeometry.center.y);
  const translated=projectPosePreview({...identity,cameraPosition:[0.1,0,1]},720,260)!;
  assert.ok(translated.center.x>identityGeometry.center.x,'translation is represented in camera metres');
});

test('preview rejects malformed quaternions, invalid metric data and degenerate views',()=>{
  assert.equal(projectPosePreview({...identity,cameraQuaternion:[0,0,0,0]},720,260),null);
  assert.equal(projectPosePreview({...identity,cameraPosition:[0,0,-1]},720,260),null);
  assert.equal(projectPosePreview({...identity,cameraPosition:[NaN,0,1]},720,260),null);
  assert.equal(projectPosePreview(identity,0,260),null);
});
