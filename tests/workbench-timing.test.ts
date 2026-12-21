import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkbenchTiming } from '../src/input/workbenchTiming.ts';

test('workbench rates exclude frozen time and count video callback gaps',()=>{
  const timing=new WorkbenchTiming(); timing.start(1000);
  timing.display();timing.display();timing.video(8);timing.video(11);timing.pause(2000);
  assert.deepEqual(timing.snapshot(9000,1),{activeSeconds:1,processedFps:1,workbenchDisplayFps:2,observedVideoFps:2,observedVideoFrames:2,missedVideoCallbacks:2});
  timing.start(10000);timing.video(50);timing.display();timing.pause(11000);
  const result=timing.snapshot(20000,2);
  assert.equal(result.activeSeconds,2);assert.equal(result.missedVideoCallbacks,2);
  assert.equal(result.observedVideoFps,1.5);assert.equal(result.workbenchDisplayFps,1.5);
});
