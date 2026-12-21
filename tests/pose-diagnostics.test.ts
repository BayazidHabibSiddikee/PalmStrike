import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanarPose } from '../src/input/planarPose.ts';
import { PoseDiagnosticHistory, poseDiagnosticSample } from '../src/input/poseDiagnostics.ts';
import { PoseFilter } from '../src/input/poseFilter.ts';

const id='chevalier_sword' as const;
const pose=(angle=0,x=0):PlanarPose=>({translation:[x,0.2,1],rotationColumns:[[Math.cos(angle),0,-Math.sin(angle)],[0,1,0],[Math.sin(angle),0,Math.cos(angle)]],reprojectionErrorPx:0.4,inlierCount:4,totalCount:4});

test('pose diagnostics compare raw and filtered metric translation and orientation',()=>{
  const filter=new PoseFilter(180,300);
  const first=filter.update(pose(),id,0)!;
  const raw=pose(Math.PI/6,0.12),filtered=filter.update(raw,id,180)!;
  const sample=poseDiagnosticSample(180,true,0.9,raw,filtered);
  assert.equal(sample.detected,true);
  assert.equal(sample.confidence,0.9);
  assert.equal(sample.reprojectionRmsPx,0.4);
  assert.ok(sample.translationResidualM!>0.005);
  assert.ok(sample.rotationResidualDegrees!>1.5);
  assert.ok(sample.rawPosition&&sample.filteredPosition&&sample.rawOrientation&&sample.filteredOrientation);
  assert.ok(first.cameraPosition[0]===0);
});

test('diagnostic history is independent by marker, bounded, and snapshots do not mutate it',()=>{
  const history=new PoseDiagnosticHistory(2),sample=poseDiagnosticSample(0,true,1,pose(),null);
  history.push('chevalier_sword',sample);history.push('chevalier_sword',{...sample,timeMs:1});history.push('chevalier_sword',{...sample,timeMs:2});
  history.push('soulsucker_sword',{...sample,timeMs:9});
  assert.deepEqual(history.get('chevalier_sword').map(entry=>entry.timeMs),[1,2]);
  assert.deepEqual(history.get('soulsucker_sword').map(entry=>entry.timeMs),[9]);
  const snapshot=history.snapshot();snapshot.chevalier_sword.length=0;
  assert.equal(history.get('chevalier_sword').length,2);
  history.clear();assert.equal(history.get('soulsucker_sword').length,0);
});

test('missing detection records zero confidence without inventing pose errors',()=>{
  const sample=poseDiagnosticSample(30,false,0,null,null);
  assert.equal(sample.detected,false);assert.equal(sample.confidence,0);
  assert.equal(sample.reprojectionRmsPx,null);assert.equal(sample.translationResidualM,null);assert.equal(sample.rotationResidualDegrees,null);
});
