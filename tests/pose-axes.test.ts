import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectPoseAxes } from '../src/input/poseAxes.ts';
import { PoseFilter } from '../src/input/poseFilter.ts';
import type { PlanarPose } from '../src/input/planarPose.ts';

const c={width:320,height:240,fx:300,fy:300,cx:160,cy:120,k1:0,k2:0,p1:0,p2:0,k3:0};
function pose(angle:number):PlanarPose {const s=Math.sin(angle),co=Math.cos(angle);return {translation:[0,0,1],rotationColumns:[[co,s,0],[-s,co,0],[0,0,1]],reprojectionErrorPx:0,inlierCount:4,totalCount:4};}
test('projected axes follow camera coordinates and marker rotation',()=>{
  const f=new PoseFilter(), identity=f.update(pose(0),'chevalier_sword',0)!;
  const a=projectPoseAxes(c,identity,0.1)!;
  assert.deepEqual(a.origin,{x:160,y:120});assert.deepEqual(a.x,{x:190,y:120});assert.deepEqual(a.y,{x:160,y:150});assert.deepEqual(a.z,{x:160,y:120});
  f.reset();const rotated=projectPoseAxes(c,f.update(pose(Math.PI/2),'chevalier_sword',0)!,0.1)!;
  assert.ok(Math.abs(rotated.x.x-160)<1e-8 && Math.abs(rotated.x.y-150)<1e-8);
  assert.ok(Math.abs(rotated.y.x-130)<1e-8 && Math.abs(rotated.y.y-120)<1e-8);
});
test('axes reject invalid orientation and endpoints behind camera',()=>{
  const f=new PoseFilter(), p=f.update(pose(0),'chevalier_sword',0)!;
  assert.equal(projectPoseAxes(c,{...p,cameraQuaternion:[0,0,0,0]}),null);
  assert.equal(projectPoseAxes(c,{...p,cameraPosition:[0,0,-1]}),null);
  assert.equal(projectPoseAxes(c,p,0),null);
});
