import test from 'node:test';
import assert from 'node:assert/strict';
import { RenderCallRateMonitor } from '../src/game/renderCallRate.ts';

test('renderer rate counts actual frame-counter increments in one-second windows',()=>{
  const monitor=new RenderCallRateMonitor();
  assert.equal(monitor.record(0,100),false);
  for(let step=1;step<60;step++)assert.equal(monitor.record(step*1000/60,100+step),false);
  assert.equal(monitor.record(1000,160),true);
  const result=monitor.snapshot();
  assert.equal(result.backend,'webgl');assert.equal(result.sampleCount,1);
  assert.equal(result.medianCallsPerSecond,60);assert.equal(result.p95CallsPerSecond,60);
});

test('renderer rate reports robust rolling percentiles and handles long stalls without a false sample',()=>{
  const monitor=new RenderCallRateMonitor();
  let time=0,frame=0;
  for(const fps of [60,58,30,59]){monitor.record(time,frame);time+=1000;frame+=fps;monitor.record(time,frame);}
  const result=monitor.snapshot();
  assert.equal(result.sampleCount,4);assert.equal(result.medianCallsPerSecond,58.5);assert.equal(result.p95CallsPerSecond,59.85);
  assert.equal(monitor.record(time+5000,frame+1),false);
  assert.equal(monitor.snapshot().sampleCount,4);
});

test('unsupported renderer metrics remain unavailable and counter resets resynchronize',()=>{
  const monitor=new RenderCallRateMonitor();
  monitor.record(0,null);assert.equal(monitor.snapshot().backend,'unavailable');
  monitor.record(10,20);monitor.record(1010,80);assert.equal(monitor.snapshot().sampleCount,1);
  assert.equal(monitor.record(1020,0),false);
  assert.equal(monitor.snapshot().sampleCount,0,'a restarted renderer must not mix old counters with a new renderer');
  assert.throws(()=>monitor.record(-1,0),/timestamp/);
});
