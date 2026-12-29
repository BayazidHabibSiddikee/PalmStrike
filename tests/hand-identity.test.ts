import { expect, test } from 'bun:test';
import type { HandReading } from '../src/input/handWorkerProtocol.ts';
import { HandIdentityTracker } from '../src/input/handIdentity.ts';

function palm(x: number, y = 0.65): HandReading['landmarks'][number] {
  return Array.from({ length: 21 }, (_, i) => ({
    x: 1 - x + (i === 0 ? 0 : (i % 4) * 0.012),
    y: y + (i === 0 ? 0.06 : -0.02),
    z: 0, visibility: 1,
  }));
}
function reading(items: Array<{ x: number; label?: string; y?: number }>): HandReading {
  return {
    landmarks: items.map(i => palm(i.x, i.y)),
    handedness: items.map(i => i.label ? [{
      categoryName: i.label, displayName: i.label, score: 0.95, index: 0,
    }] : []),
  };
}
const sideAt = (a: ReturnType<HandIdentityTracker['update']>, x: number) =>
  a.find(h => Math.abs(1 - h.lm[0].x - x) < 0.001)?.side;

test('single hand retains identity despite one flipped or missing handedness label', () => {
  const tracker = new HandIdentityTracker();
  expect(tracker.update(reading([{ x: 0.32, label: 'Right' }]), 1000)[0].side).toBe('Left');
  const flipped = tracker.update(reading([{ x: 0.34, label: 'Left' }]), 1050);
  expect(flipped[0].side).toBe('Left');
  expect(flipped[0].continuous).toBeTrue();
  const missing = tracker.update(reading([{ x: 0.35 }]), 1100);
  expect(missing[0].side).toBe('Left');
});

test('two hands retain unique identity through order changes, duplicate labels and a crossing', () => {
  const tracker = new HandIdentityTracker();
  tracker.update(reading([{x:0.30,label:'Right'}, {x:0.70,label:'Left'}]), 1000);
  const step = (time:number, a:number,b:number, duplicate = false) =>
    tracker.update(reading([{x:b,label:'Left'},{x:a,label:duplicate?'Left':'Right'}]), time);
  expect(sideAt(step(1050,0.38,0.62),0.38)).toBe('Left');
  expect(sideAt(step(1100,0.46,0.54,true),0.46)).toBe('Left');
  const crossed = step(1150,0.54,0.46,true);
  expect(sideAt(crossed,0.54)).toBe('Left');
  expect(sideAt(crossed,0.46)).toBe('Right');
  expect(sideAt(step(1200,0.62,0.38),0.62)).toBe('Left');
});

test('occluded hand is never emitted; quick return retains identity but cannot inherit velocity', () => {
  const tracker = new HandIdentityTracker();
  tracker.update(reading([{x:0.3,label:'Right'}, {x:0.7,label:'Left'}]), 1000);
  const only = tracker.update(reading([{x:0.69,label:'Right'}]), 1050);
  expect(only).toHaveLength(1);
  expect(only[0].side).toBe('Right');
  const back = tracker.update(reading([{x:0.32,label:'Left'},{x:0.68,label:'Left'}]), 1100);
  expect(sideAt(back,0.32)).toBe('Left');
  expect(back.find(h=>h.side==='Left')?.continuous).toBeFalse();
  expect(tracker.update(reading([]),1150)).toEqual([]);
  const later = tracker.update(reading([{x:0.32,label:'Left'}]), 1600);
  expect(later[0].side).toBe('Right');
  expect(later[0].continuous).toBeFalse();
});

test('new, reset, stale and malformed observations cannot create continuous tracks', () => {
  const tracker = new HandIdentityTracker();
  expect(tracker.update(reading([{x:0.3,label:'Right'}]),1000)[0].continuous).toBeFalse();
  expect(tracker.update(reading([{x:0.3,label:'Right'}]),1401)[0].continuous).toBeFalse();
  tracker.reset();
  expect(tracker.update(reading([{x:0.3,label:'Left'}]),1300)[0].side).toBe('Right');
  const malformed=reading([{x:NaN,label:'Right'}]);
  expect(tracker.update(malformed,1350)).toEqual([]);
  const truncated=reading([{x:0.3,label:'Right'}]);truncated.landmarks[0].pop();
  expect(tracker.update(truncated,1400)).toEqual([]);
});

test('consecutive confidently labelled jabs remain continuous at slower camera cadence',()=>{
 const tracker=new HandIdentityTracker();
 tracker.update(reading([{x:.25,label:'Right'},{x:.75,label:'Left'}]),1000);
 const step=tracker.update(reading([{x:.52,label:'Right'},{x:.75,label:'Left'}]),1320);
 expect(step.find(h=>h.side==='Left')?.continuous).toBeTrue();
 tracker.update(reading([]),1350);
 const back=tracker.update(reading([{x:.28,label:'Right'},{x:.75,label:'Left'}]),1380);
 expect(back.every(h=>!h.continuous)).toBeTrue();
});
