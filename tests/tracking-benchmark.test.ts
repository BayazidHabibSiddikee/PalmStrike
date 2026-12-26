import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTrackingFixture, type TrackingFixture } from '../src/input/trackingBenchmark.ts';

test('annotated replay benchmark reports misses, reacquisition, identity changes, frame gaps and latency',()=>{
  const fixture:TrackingFixture={version:1,frames:[
    {timestampMs:0,sourceFrameIndex:10,expected:[{id:'left',x:0.2,y:0.5}],detections:[{trackId:4,x:0.2,y:0.5}],processingMs:2},
    {timestampMs:33,sourceFrameIndex:11,expected:[{id:'left',x:0.22,y:0.5}],detections:[{trackId:4,x:0.22,y:0.5}],processingMs:4},
    {timestampMs:66,sourceFrameIndex:13,expected:[{id:'left',x:0.24,y:0.5}],detections:[{trackId:8,x:0.24,y:0.5}],processingMs:6},
    {timestampMs:99,sourceFrameIndex:14,expected:[{id:'left',x:0.26,y:0.5}],detections:[],processingMs:8},
    {timestampMs:132,sourceFrameIndex:15,expected:[{id:'left',x:0.28,y:0.5}],detections:[{trackId:9,x:0.28,y:0.5}],processingMs:10},
  ]};
  const result=evaluateTrackingFixture(fixture);
  assert.deepEqual({frames:result.frames,gaps:result.sourceFrameGaps,expected:result.expectedVisible,matched:result.matched,
    gapEvents:result.sourceGapEvents,missed:result.missed,falsePositive:result.falsePositive,switches:result.identitySwitches,
    swaps:result.identitySwapEvents,swappedTargets:result.identitySwappedTargets,reacquisitions:result.reacquisitions},
    {frames:5,gaps:1,expected:5,matched:4,gapEvents:1,missed:1,falsePositive:0,switches:2,swaps:0,swappedTargets:0,reacquisitions:1});
  assert.equal(result.precision,1);assert.equal(result.recall,0.8);
  assert.equal(result.medianProcessingMs,6);assert.equal(result.p95ProcessingMs,9.6);
  assert.ok(Math.abs(result.medianCallbackFps!-1000/33)<1e-8);
});

test('benchmark confirms a two-target track-ID swap separately from ordinary identity changes',()=>{
  const expected=[{id:'left-hand',x:0.25,y:0.5},{id:'right-hand',x:0.75,y:0.5}];
  const report=evaluateTrackingFixture({version:1,frames:[
    {timestampMs:0,sourceFrameIndex:0,expected,detections:[{trackId:11,x:0.25,y:0.5},{trackId:22,x:0.75,y:0.5}]},
    {timestampMs:33,sourceFrameIndex:1,expected,detections:[{trackId:22,x:0.25,y:0.5},{trackId:11,x:0.75,y:0.5}]},
  ]});
  assert.equal(report.identitySwitches,2);
  assert.equal(report.identitySwapEvents,1);
  assert.equal(report.identitySwappedTargets,2);
  assert.equal(report.sourceGapEvents,0);
});

test('source-index gaps count missing frames and separate discontinuities without claiming sensor loss',()=>{
  const result=evaluateTrackingFixture({version:1,frames:[0,1,4,7].map((sourceFrameIndex)=>({timestampMs:sourceFrameIndex*33,
    sourceFrameIndex,expected:[],detections:[]}))});
  assert.equal(result.sourceFrameGaps,4);
  assert.equal(result.sourceGapEvents,2);
});

test('assignment maximizes matched identities before minimizing pixel distance',()=>{
  const result=evaluateTrackingFixture({version:1,frames:[{timestampMs:0,sourceFrameIndex:0,
    expected:[{id:'a',x:0.1,y:0.5},{id:'b',x:0.2,y:0.5}],
    detections:[{trackId:1,x:0.11,y:0.5},{trackId:2,x:0.02,y:0.5}]}]},0.1);
  assert.equal(result.matched,2);
  assert.equal(result.missed,0);
});

test('unmatched extra tracks count as false positives and invalid fixtures are rejected',()=>{
  const result=evaluateTrackingFixture({version:1,frames:[{timestampMs:0,sourceFrameIndex:0,expected:[{id:'a',x:0.1,y:0.1}],
    detections:[{trackId:1,x:0.1,y:0.1},{trackId:2,x:0.9,y:0.9}]}]});
  assert.equal(result.falsePositive,1);assert.equal(result.precision,0.5);
  assert.throws(()=>evaluateTrackingFixture({version:1,frames:[{timestampMs:0,sourceFrameIndex:0,expected:[],detections:[{trackId:1,x:2,y:0}]}]}),/Invalid or duplicate detection/);
  assert.throws(()=>evaluateTrackingFixture({version:1,frames:[{timestampMs:0,sourceFrameIndex:Number.MAX_SAFE_INTEGER+1,expected:[],detections:[]}]}),/Invalid tracking frame/);
  assert.throws(()=>evaluateTrackingFixture({version:2,frames:[]}),/version/);
  assert.throws(()=>evaluateTrackingFixture({version:1,frames:[{timestampMs:1,sourceFrameIndex:2,expected:[],detections:[]},{timestampMs:1,sourceFrameIndex:2,expected:[],detections:[]}]}),/increase/);
  const empty=evaluateTrackingFixture({version:1,frames:[{timestampMs:0,sourceFrameIndex:0,expected:[],detections:[]}]});
  assert.equal(empty.precision,null);assert.equal(empty.recall,null);
});
