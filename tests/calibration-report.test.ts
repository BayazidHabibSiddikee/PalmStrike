import test from 'node:test';
import assert from 'node:assert/strict';
import { readCalibrationErrorReport } from '../src/input/calibrationReport.ts';

test('fit report summarizes per-view reprojection errors and warnings', () => {
  const report = readCalibrationErrorReport({ rmsPixels: Math.sqrt((0.2**2+1.4**2+0.6**2)/3), perViewRmsPixels: [0.2, 1.4, 0.6], warnings: ['low tilt spread'] });
  assert.equal(report.kind, 'fit');
  assert.equal(report.medianRmsPixels, 0.6);
  assert.ok(Math.abs(report.p95RmsPixels - 1.32) < 1e-12);
  assert.equal(report.maxRmsPixels, 1.4);
  assert.equal(report.passed, null);
  assert.deepEqual(report.warnings, ['low tilt spread']);
});

test('held-out report preserves its threshold and evaluation result', () => {
  const report = readCalibrationErrorReport({
    rmsPixels: Math.sqrt((0.5**2+1.3**2)/2), medianRmsPixels: 0.9, p95RmsPixels: 1.26, maxRmsPixels: 1.3,
    thresholdPixels: 1.5, passed: true, sourceOverlapCheck: 'verified', perViewRmsPixels: [0.5, 1.3],
  });
  assert.equal(report.kind, 'held-out');
  assert.equal(report.thresholdPixels, 1.5);
  assert.equal(report.maxViewThresholdPixels, null,'older held-out reports stay readable');
  assert.equal(report.passed, true);
  assert.equal(report.sourceOverlapCheck, 'verified');
});

test('held-out report validates and preserves the independent per-view error ceiling',()=>{
  const report=readCalibrationErrorReport({rmsPixels:Math.sqrt((0.1**2+2.2**2)/2),medianRmsPixels:1.15,p95RmsPixels:2.095,maxRmsPixels:2.2,
    thresholdPixels:1.5,maxViewThresholdPixels:2,passed:false,perViewRmsPixels:[0.1,2.2]});
  assert.equal(report.maxViewThresholdPixels,2);
  assert.equal(report.passed,false);
  assert.throws(()=>readCalibrationErrorReport({rmsPixels:0.1,perViewRmsPixels:[0.1],thresholdPixels:1.5,passed:true,maxViewThresholdPixels:0}),/per-view threshold/);
});

test('calibration summaries and held-out pass state must agree with per-view errors',()=>{
  const errors=[0.5,1.3],rms=Math.sqrt((errors[0]**2+errors[1]**2)/2);
  const valid={rmsPixels:rms,medianRmsPixels:0.9,p95RmsPixels:1.26,maxRmsPixels:1.3,views:2,
    thresholdPixels:1.5,maxViewThresholdPixels:1.2,passed:false,perViewRmsPixels:errors};
  assert.equal(readCalibrationErrorReport(valid).passed,false);
  assert.throws(()=>readCalibrationErrorReport({...valid,rmsPixels:0.2}),/Aggregate RMS/);
  assert.throws(()=>readCalibrationErrorReport({...valid,views:3}),/view count/);
  assert.throws(()=>readCalibrationErrorReport({...valid,maxRmsPixels:0.9}),/maxRmsPixels/);
  assert.throws(()=>readCalibrationErrorReport({...valid,passed:true}),/pass state/);
  assert.throws(()=>readCalibrationErrorReport({...valid,thresholdPixels:0}),/threshold must be positive/);
  assert.throws(()=>readCalibrationErrorReport({rmsPixels:0.2,perViewRmsPixels:[0.5,1.3]}),/Aggregate RMS/);
});

test('malformed or oversized calibration reports are rejected', () => {
  assert.throws(() => readCalibrationErrorReport(null), /JSON object/);
  assert.throws(() => readCalibrationErrorReport({ rmsPixels: 1, perViewRmsPixels: [] }), /1–200/);
  assert.throws(() => readCalibrationErrorReport({ rmsPixels: 1, perViewRmsPixels: [NaN] }), /finite/);
  assert.throws(() => readCalibrationErrorReport({ rmsPixels: 1, perViewRmsPixels: [1], passed: true }), /threshold/);
  assert.throws(() => readCalibrationErrorReport({ rmsPixels: 1, perViewRmsPixels: [1], sourceOverlapCheck: 'maybe' }), /overlap status/);
  assert.throws(() => readCalibrationErrorReport({ rmsPixels: 1, perViewRmsPixels: Array(201).fill(1) }), /1–200/);
});
