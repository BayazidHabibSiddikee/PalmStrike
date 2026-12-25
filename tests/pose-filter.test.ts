import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PoseFilter } from '../src/input/poseFilter.ts';
import type { PlanarPose } from '../src/input/planarPose.ts';

function pose(angle:number,x=0):PlanarPose {
  const c=Math.cos(angle),s=Math.sin(angle);
  return {translation:[x,0.2,1],rotationColumns:[[c,s,0],[-s,c,0],[0,0,1]],reprojectionErrorPx:0.3,inlierCount:4,totalCount:4};
}
const id='chevalier_sword' as const;
test('pose filter converts camera axes and holds then expires a lost measurement',()=>{
  const filter=new PoseFilter();const first=filter.update(pose(0),id,0)!;
  assert.deepEqual(first.cameraQuaternion,[0,0,0,1]);
  assert.ok(first.threeQuaternion.every((v,i)=>Math.abs(v-[1,0,0,0][i])<1e-10));
  assert.deepEqual(first.threePosition,[0,-0.2,-1]);
  const held=filter.update(null,null,200)!;assert.equal(held.held,true);assert.equal(held.ageMs,200);
  assert.equal(filter.update(null,null,301),null);
  assert.equal(filter.update(pose(0),id,300),null,'out-of-order timestamps cannot revive a stale pose');
});
test('quaternion smoothing crosses the 180-degree boundary along the short arc',()=>{
  const filter=new PoseFilter(180,300);
  filter.update(pose(179*Math.PI/180),id,0);
  const result=filter.update(pose(-179*Math.PI/180,0.1),id,180)!;
  assert.ok(Math.abs(result.cameraQuaternion[2])>0.99);
  assert.ok(result.cameraPosition[0]>0 && result.cameraPosition[0]<0.1);
  assert.ok(Math.abs(Math.hypot(...result.threeQuaternion)-1)<1e-10);
});
test('invalid poses do not refresh the hold and a different marker cannot inherit it',()=>{
  const filter=new PoseFilter();filter.update(pose(0),id,0);
  const invalid=pose(0);invalid.rotationColumns[0]=[2,0,0];
  assert.equal(filter.update(invalid,id,100)?.held,true);
  assert.equal(filter.update(invalid,id,301),null);
  filter.update(pose(0),id,400);
  assert.equal(filter.update(invalid,'soulsucker_sword',450),null);
  assert.equal(filter.update(pose(0),'soulsucker_sword',500)?.weaponId,'soulsucker_sword');
});

test('pose filter rejects inconsistent or insufficient correspondence consensus',()=>{
  const filter=new PoseFilter();
  const weak={...pose(0),inlierCount:4,totalCount:6};
  assert.equal(filter.update(weak,id,0),null,'a pose below the estimator consensus floor must not start a track');
  const accepted={...pose(0),inlierCount:5,totalCount:6};
  assert.equal(filter.update(accepted,id,16)?.held,false,'the minimum 80% consensus remains usable');
  const malformed={...pose(0),inlierCount:7,totalCount:6};
  assert.equal(filter.update(malformed,id,32)?.held,true,'invalid counts do not refresh the accepted pose');
  assert.equal(filter.update(malformed,id,400),null,'invalid counts expire using the last valid measurement');
});

test('fast marker motion lowers smoothing lag while slow jitter remains strongly damped',()=>{
  const fast=new PoseFilter(180,300),slow=new PoseFilter(180,300);
  fast.update(pose(0),id,0);slow.update(pose(0),id,0);
  const fastTarget=fast.update(pose(0,0.4),id,50)!;
  const slowTarget=slow.update(pose(0,0.01),id,50)!;
  assert.ok(fastTarget.smoothingTauMs!<slowTarget.smoothingTauMs!);
  assert.ok(fastTarget.cameraPosition[0]/0.4>slowTarget.cameraPosition[0]/0.01*1.5,
    `fast response ${fastTarget.cameraPosition[0]/0.4}, slow response ${slowTarget.cameraPosition[0]/0.01}`);
});

test('brief loss predicts bounded translation and orientation, then holds and expires',()=>{
  const filter=new PoseFilter(60,300,80);
  filter.update(pose(0),id,0);
  const moving=filter.update(pose(0.6,0.12),id,100)!;
  const held50=filter.update(null,id,150)!;
  const held180=filter.update(null,id,280)!;
  assert.equal(held50.predictionMs,50);
  assert.equal(held180.predictionMs,80,'prediction must stop at its configured horizon');
  assert.ok(held50.cameraPosition[0]>moving.cameraPosition[0]);
  assert.ok(held180.cameraPosition[0]>=held50.cameraPosition[0]);
  const angle=(q:readonly number[])=>Math.atan2(2*(q[3]*q[2]),1-2*q[2]*q[2]);
  assert.ok(Math.abs(angle(held50.cameraQuaternion))>Math.abs(angle(moving.cameraQuaternion)));
  assert.ok(Math.abs(Math.hypot(...held50.cameraQuaternion)-1)<1e-9);
  assert.equal(filter.update(null,id,401),null,'prediction cannot outlive the explicit pose hold');
});

test('reacquisition resumes from the predicted path without a marker-identity transfer',()=>{
  const filter=new PoseFilter(80,300,80);
  filter.update(pose(0),id,0);filter.update(pose(0,0.08),id,100);
  const predicted=filter.update(null,id,150)!;
  const reacquired=filter.update(pose(0.16,0.16),id,200)!;
  assert.equal(reacquired.weaponId,id);
  assert.ok(Math.abs(reacquired.cameraPosition[0]-predicted.cameraPosition[0])<0.1);
  assert.equal(reacquired.held,false);
});

test('brief impossible translation and planar rotation flips are held instead of snapping',()=>{
  const filter=new PoseFilter(80,300,80);filter.update(pose(0),id,0);
  const translation=filter.update(pose(0,0.5),id,16)!;
  assert.equal(translation.measurementRejected,'translation');assert.equal(translation.held,true);
  const flip=filter.update(pose(Math.PI),id,32)!;
  assert.equal(flip.measurementRejected,'rotation');assert.equal(flip.held,true);
  assert.ok(flip.cameraQuaternion[3]>0.99,'rejected 180-degree ambiguity must retain the prior orientation');
  const valid=filter.update(pose(0,0.02),id,48)!;
  assert.equal(valid.measurementRejected,undefined);assert.equal(valid.held,false);
  assert.ok(Math.abs(valid.cameraQuaternion[3])>0.99,'valid reacquisition should resume without a rotation flip');
});
