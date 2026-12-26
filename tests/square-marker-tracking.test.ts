import test from 'node:test';
import assert from 'node:assert/strict';
import { SquareMarkerTracker } from '../src/input/squareMarkerTracking.ts';
import type { SquareMarker } from '../src/input/squareMarker.ts';
import type { MarkerWeaponId } from '../src/input/weaponMarker.ts';

function marker(weaponId:MarkerWeaponId,x:number,y=100,size=60):SquareMarker {
  return {weaponId,errors:0,corners:[{x:x-size/2,y:y-size/2},{x:x+size/2,y:y-size/2},{x:x+size/2,y:y+size/2},{x:x-size/2,y:y+size/2}]};
}

test('same-ID square markers keep independent tracks through crossings and detector reorder',()=>{
  const tracker=new SquareMarkerTracker();
  const first=tracker.update([marker('chevalier_sword',60,80),marker('chevalier_sword',260,120)],0);
  const a=first[0].trackId,b=first[1].trackId;
  assert.notEqual(a,b);
  tracker.update([marker('chevalier_sword',200,120),marker('chevalier_sword',120,80)],100);
  const crossed=tracker.update([marker('chevalier_sword',140,120),marker('chevalier_sword',180,80)],200);
  assert.equal(crossed.find(item=>item.trackId===a)?.marker.corners[0].x,150);
  assert.equal(crossed.find(item=>item.trackId===a)?.marker.corners[0].y,50);
  assert.equal(crossed.find(item=>item.trackId===b)?.marker.corners[0].x,110);
  assert.equal(crossed.find(item=>item.trackId===b)?.marker.corners[0].y,90);
  const after=tracker.update([marker('chevalier_sword',70,120),marker('chevalier_sword',250,80)],300);
  assert.equal(after.find(item=>item.trackId===a)?.marker.corners[0].x,220);
  assert.equal(after.find(item=>item.trackId===a)?.marker.corners[0].y,50);
  assert.equal(after.find(item=>item.trackId===b)?.marker.corners[0].x,40);
  assert.equal(after.find(item=>item.trackId===b)?.marker.corners[0].y,90);
});

test('same-ID hand crossing keeps identity when one target is briefly occluded',()=>{
  const tracker=new SquareMarkerTracker(2,180,420);
  const first=tracker.update([marker('chevalier_sword',50,85),marker('chevalier_sword',270,155)],0);
  const left=first.find(item=>item.marker.corners[0].y===55)!.trackId;
  const right=first.find(item=>item.marker.corners[0].y===125)!.trackId;
  tracker.update([marker('chevalier_sword',110,90),marker('chevalier_sword',210,150)],100);
  tracker.update([marker('chevalier_sword',170,95),marker('chevalier_sword',150,145)],200);
  const oneVisible=tracker.update([marker('chevalier_sword',210,100)],250);
  assert.equal(oneVisible.length,2);
  assert.equal(oneVisible.find(item=>item.detected)?.trackId,left);
  assert.equal(oneVisible.find(item=>!item.detected)?.trackId,right);
  const recovered=tracker.update([marker('chevalier_sword',230,105),marker('chevalier_sword',90,140)],300);
  assert.equal(recovered.find(item=>item.trackId===left)?.marker.corners[0].x,200);
  assert.equal(recovered.find(item=>item.trackId===right)?.marker.corners[0].x,60);
  assert.equal(tracker.metrics.reacquisitions,1);
});

test('fast same-ID crossing preserves anatomical tracks through a one-frame occlusion and detector reorder',()=>{
  const tracker=new SquareMarkerTracker(2,180,420);
  const initial=tracker.update([marker('chevalier_sword',60,70),marker('chevalier_sword',260,150)],0);
  const upper=initial.find(item=>item.marker.corners[0].y===40)!.trackId;
  const lower=initial.find(item=>item.marker.corners[0].y===120)!.trackId;
  tracker.update([marker('chevalier_sword',120,85),marker('chevalier_sword',200,135)],100);

  // The trajectories cross between samples. At the next sample the lower
  // target is occluded, so the remaining observation must follow velocity,
  // not detector array order or the last visible position alone.
  const crossing=tracker.update([marker('chevalier_sword',180,100)],200);
  assert.equal(crossing.find(item=>item.detected)?.trackId,upper);
  assert.equal(crossing.find(item=>!item.detected)?.trackId,lower);

  const recovered=tracker.update([marker('chevalier_sword',110,112),marker('chevalier_sword',210,108)],250);
  assert.equal(recovered.find(item=>item.trackId===upper)?.marker.corners[0].x,180);
  assert.equal(recovered.find(item=>item.trackId===lower)?.marker.corners[0].x,80);
  assert.equal(tracker.metrics.reacquisitions,1);
});

test('brief occlusion retains track IDs and expiry allocates a fresh physical track',()=>{
  const tracker=new SquareMarkerTracker(2,180,420);
  const [initial]=tracker.update([marker('soulsucker_sword',100)],0);
  const held=tracker.update([],120);
  assert.equal(held.length,1);assert.equal(held[0].trackId,initial.trackId);assert.equal(held[0].detected,false);
  assert.equal(tracker.metrics.targetLossEvents,1);
  const recovered=tracker.update([marker('soulsucker_sword',120)],160);
  assert.equal(recovered[0].trackId,initial.trackId);assert.equal(recovered[0].detected,true);
  assert.equal(tracker.metrics.reacquisitions,1);
  assert.equal(tracker.update([],700).length,0);
  const reacquired=tracker.update([marker('soulsucker_sword',125)],710);
  assert.notEqual(reacquired[0].trackId,initial.trackId);
});

test('a fast but in-gate observation keeps its track instead of paying the new-track penalty',()=>{
  const tracker=new SquareMarkerTracker(2);
  const [initial]=tracker.update([marker('soulsucker_sword',60)],0);
  // 95 px is inside this marker's 99 px association gate. The old fixed
  // new-track cost of 92 incorrectly preferred an eviction and fresh ID.
  const fast=tracker.update([marker('soulsucker_sword',155)],100).find(track=>track.detected)!;
  assert.equal(fast.trackId,initial.trackId);
  assert.equal(fast.detected,true);
  assert.equal(tracker.metrics.targetLossEvents,0);
});

test('a marker returning after an unobserved camera gap cannot inherit an expired track ID',()=>{
  const tracker=new SquareMarkerTracker(2,180,420);
  const [initial]=tracker.update([marker('soulsucker_sword',120)],0);
  const [returned]=tracker.update([marker('soulsucker_sword',121)],421);
  assert.notEqual(returned.trackId,initial.trackId);
  assert.equal(returned.detected,true);
  assert.equal(tracker.metrics.targetLossEvents,0,'a callback gap cannot prove when or whether the target became invisible');
  assert.equal(tracker.metrics.reacquisitions,0);
});

test('decoded weapon identity changes remain explicit without changing spatial track identity',()=>{
  const tracker=new SquareMarkerTracker();
  const [initial]=tracker.update([marker('chevalier_sword',140)],0);
  const [changed]=tracker.update([marker('soulsucker_sword',142)],40);
  assert.equal(changed.trackId,initial.trackId);
  assert.equal(changed.identityChanged,true);
  assert.equal(tracker.metrics.decodedIdentityChanges,1);
  assert.equal(tracker.identity(changed.trackId),'soulsucker_sword');
  const [stable]=tracker.update([marker('soulsucker_sword',145)],80);
  assert.equal(stable.identityChanged,false);
});

test('tracker bounds marker count and validates timing configuration',()=>{
  assert.throws(()=>new SquareMarkerTracker(9),/limits/);
  const tracker=new SquareMarkerTracker(1);
  assert.equal(tracker.update([marker('chevalier_sword',40),marker('soulsucker_sword',220)],0).length,1);
  assert.throws(()=>tracker.update([],Infinity),/timestamp/);
});

test('out-of-order marker callbacks cannot rewind motion prediction until an explicit reset',()=>{
  const tracker=new SquareMarkerTracker();
  const first=tracker.update([marker('chevalier_sword',100)],200)[0];
  tracker.update([marker('chevalier_sword',120)],220);
  assert.throws(()=>tracker.update([marker('chevalier_sword',30)],219),/timestamps must be monotonic/);
  assert.equal(tracker.update([marker('chevalier_sword',140)],240)[0].trackId,first.trackId);
  tracker.reset();
  assert.equal(tracker.update([marker('chevalier_sword',30)],10)[0].trackId,1);
});

test('invalid marker geometry is dropped without corrupting a valid track',()=>{
  const tracker=new SquareMarkerTracker();
  const initial=tracker.update([marker('soulsucker_sword',100)],0)[0];
  const malformed={...marker('chevalier_sword',102),corners:[{x:NaN,y:70},{x:130,y:70},{x:130,y:130},{x:70,y:130}]} as SquareMarker;
  const folded={...marker('chevalier_sword',102),corners:[marker('chevalier_sword',102).corners[0],marker('chevalier_sword',102).corners[2],marker('chevalier_sword',102).corners[1],marker('chevalier_sword',102).corners[3]]} as SquareMarker;
  const result=tracker.update([malformed,folded,marker('soulsucker_sword',104)],40);
  assert.equal(result.filter(item=>item.detected).length,1);
  assert.equal(result.find(item=>item.detected)?.trackId,initial.trackId);
  assert.equal(tracker.metrics.invalidObservations,2);
  assert.equal(tracker.identity(initial.trackId),'soulsucker_sword');
});

test('replacing a full track set records the evicted visible target loss',()=>{
  const tracker=new SquareMarkerTracker(2);
  tracker.update([marker('chevalier_sword',60),marker('soulsucker_sword',260)],0);
  tracker.update([marker('chevalier_sword',62),marker('chevalier_sword',170)],100);
  assert.equal(tracker.metrics.targetLossEvents,1);
  assert.equal(tracker.update([],200).filter(item=>!item.detected).length,2);
  assert.equal(tracker.metrics.targetLossEvents,3);
});
