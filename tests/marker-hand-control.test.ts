import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MarkerHandControl } from '../src/input/markerHandControl.ts';

test('metric marker translation maps all three axes after a steady guard baseline',()=>{
  const control=new MarkerHandControl();
  assert.equal(control.update([1,2,3],[0.2,0.5,0.4],0).ready,false);
  assert.equal(control.update([1.002,2,3],[0.2,0.5,0.4],140).ready,false);
  assert.equal(control.update([1.003,2,3.002],[0.2,0.5,0.4],281).ready,true);
  const moved=control.update([1.103,1.95,3.08],[0.2,0.5,0.4],326).target;
  assert.ok(moved);
  assert.ok(Math.abs(moved[0]-0.29)<0.01);
  assert.ok(Math.abs(moved[1]-0.455)<0.01);
  assert.ok(Math.abs(moved[2]-0.472)<0.01);
});

test('unstable setup restarts the baseline and short loss holds before full reset',()=>{
  const control=new MarkerHandControl();
  control.update([0,0,0],[0.1,0.4,0.3],0);
  control.update([0.05,0,0],[0.2,0.4,0.3],100);
  assert.equal(control.update([0.05,0,0],[0.2,0.4,0.3],240).ready,false);
  assert.equal(control.update([0.05,0,0],[0.2,0.4,0.3],390).ready,true);
  assert.ok(control.update(null,[0.2,0.4,0.3],500).target);
  assert.equal(control.update(null,[0.2,0.4,0.3],700).ready,false);
  assert.equal(control.update([1,1,1],[0.3,0.4,0.3],710).ready,false);
});
