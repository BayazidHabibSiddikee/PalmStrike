import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkbenchPerformanceHistory, type WorkbenchPerformanceSample } from '../src/input/workbenchPerformance.ts';

const sample=(timeMs:number):WorkbenchPerformanceSample=>({timeMs,markerDetectionMs:1+timeMs/10,squareDetectionMs:2,checkerboardDetectionMs:null,processedFps:30,displayFps:60,observedVideoFps:29,missedVideoCallbacks:1});

test('workbench performance history stays bounded and exports an independent snapshot',()=>{
  const history=new WorkbenchPerformanceHistory(3);
  for(let time=0;time<5;time++)history.push(sample(time));
  assert.deepEqual(history.get().map(item=>item.timeMs),[2,3,4]);
  assert.equal(history.get()[0].checkerboardDetectionMs,null);
  const exported=history.snapshot();exported.pop();
  assert.equal(history.get().length,3);
  history.clear();assert.equal(history.get().length,0);
});
