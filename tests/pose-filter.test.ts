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
