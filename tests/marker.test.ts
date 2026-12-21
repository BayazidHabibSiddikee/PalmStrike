import { test } from 'node:test';
import assert from 'node:assert/strict';
import { associateMarkers, MarkerDetector, MarkerTracker } from '../src/input/weaponMarker.ts';

function image(cx: number, cy: number, rx: number, ry: number, solid = false) {
  const data = new Uint8ClampedArray(320 * 240 * 4);
  for (let i = 0; i < 320 * 240; i++) {
    const r = Math.hypot((i % 320 - cx) / rx, (Math.floor(i / 320) - cy) / ry);
    const dark = r < 1 && (solid || Math.floor(r * 4) % 2 === 1);
    const value = (dark ? 31 : 193) + i % 17;
    data.fill(value, 4 * i, 4 * i + 3);
    data[4 * i + 3] = 255;
  }
  return data;
}

function codedImage(id: 'chevalier_sword' | 'soulsucker_sword', turn = 0, aspect = 1, legacy = false) {
  const data = image(160, 120, 44, 44 * aspect);
  const ctx = { data, cx: 160, cy: 120 };
  const dots: Array<[number, number, boolean]> = [
    [0, -29, true], [10, -27, id === 'chevalier_sword'], [20, -20, true],
  ];
  if (id === 'soulsucker_sword' && !legacy) dots.push([-20, 20, true], [-28, 8, true]);
  for (const [x0,y0,dark] of dots) {
    const x = ctx.cx + Math.round(x0*Math.cos(turn)-y0*Math.sin(turn));
    const y = ctx.cy + Math.round((x0*Math.sin(turn)+y0*Math.cos(turn)) * aspect);
    for (let yy=y-2; yy<=y+2; yy++) for (let xx=x-2; xx<=x+2; xx++) {
      if ((xx-x)**2+(yy-y)**2 <= 4) ctx.data[(yy*320+xx)*4] = ctx.data[(yy*320+xx)*4+1] = ctx.data[(yy*320+xx)*4+2] = dark ? 20 : 230;
    }
  }
  return data;
}

test('asymmetric marker code identifies supported weapon and estimates in-plane angle', () => {
  const detector = new MarkerDetector();
  for (const id of ['chevalier_sword','soulsucker_sword'] as const) {
    for (const angle of [0, Math.PI/4, Math.PI/2, Math.PI]) {
      const point = detector.detect(codedImage(id, angle));
      assert.ok(point, id + ' ' + angle);
      assert.equal(point.weaponId, id, `${id} at ${angle} radians`);
      assert.ok((point.confidence ?? 0) >= 0.7);
      assert.ok((point.aspectRatio ?? 0) > 0.9 && (point.tiltRadians ?? 9) < 0.5);
      assert.ok(Math.abs(Math.atan2(Math.sin((point.rotation ?? 0)-angle),Math.cos((point.rotation ?? 0)-angle))) < 0.3, `${id} expected ${angle}, got ${point.rotation}`);
    }
  }
});

test('coded markers retain identity and full-circle orientation over 24 rotations', () => {
  const detector=new MarkerDetector();
  for (const id of ['chevalier_sword','soulsucker_sword'] as const) for(let step=0;step<24;step++) {
    const angle=step*Math.PI/12, point=detector.detect(codedImage(id,angle));
    assert.equal(point?.weaponId,id,`${id} step ${step}`);
    const error=Math.abs(Math.atan2(Math.sin((point?.rotation??0)-angle),Math.cos((point?.rotation??0)-angle)));
    assert.ok(error<0.3,`${id} step ${step}: ${point?.rotation}`);
  }
});

test('legacy three-mark weapon codes remain detectable', () => {
  const detector = new MarkerDetector();
  for (const id of ['chevalier_sword', 'soulsucker_sword'] as const) {
    const point = detector.detect(codedImage(id, Math.PI / 4, 1, true));
    assert.equal(point?.weaponId, id);
  }
});

test('marker identity and orientation decoding account for elliptical perspective foreshortening', () => {
  const point = new MarkerDetector().detect(codedImage('soulsucker_sword', Math.PI / 4, 0.65));
  assert.ok(point);
  assert.equal(point.weaponId, 'soulsucker_sword');
  assert.ok((point.confidence ?? 0) >= 0.7);
  assert.ok((point.aspectRatio ?? 1) < 0.75);
  assert.ok(Math.abs(Math.sin((point.rotation ?? 0) - Math.PI / 4)) < 0.35);
});

test('marker identity survives uneven lighting and a small ring occlusion', () => {
  const frame = codedImage('chevalier_sword', 0);
  for (let y = 0; y < 240; y++) for (let x = 0; x < 320; x++) {
    const i = (y * 320 + x) * 4;
    const offset = Math.round((x / 319 - 0.5) * 64 + (y / 239 - 0.5) * 28);
    for (let channel = 0; channel < 3; channel++) frame[i + channel] = Math.max(0, Math.min(255, frame[i + channel]! + offset));
  }
  for (let y = 130; y < 143; y++) for (let x = 176; x < 193; x++) {
    const i = (y * 320 + x) * 4;
    frame[i] = frame[i + 1] = frame[i + 2] = 220;
  }
  const point = new MarkerDetector().detect(frame);
  assert.ok(point);
  assert.equal(point.weaponId, 'chevalier_sword');
  assert.ok((point.confidence ?? 0) >= 0.7);
});

test('marker identity tolerates mild camera blur', () => {
  const source = codedImage('soulsucker_sword', Math.PI / 2);
  const frame = new Uint8ClampedArray(source.length);
  for (let y = 1; y < 239; y++) for (let x = 1; x < 319; x++) {
    const i = (y * 320 + x) * 4;
    for (let channel = 0; channel < 3; channel++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += source[((y + dy) * 320 + x + dx) * 4 + channel]!;
      frame[i + channel] = Math.round(sum / 9);
    }
    frame[i + 3] = 255;
  }
  const point = new MarkerDetector().detect(frame);
  assert.ok(point);
  assert.equal(point.weaponId, 'soulsucker_sword');
});

test('detectAll returns two separated coded markers in one frame', () => {
  const a = codedImage('chevalier_sword', 0);
  const b = codedImage('soulsucker_sword', Math.PI / 2);
  const frame = new Uint8ClampedArray(320*240*4);
  for (let i=0;i<frame.length;i+=4) frame[i]=frame[i+1]=frame[i+2]=220, frame[i+3]=255;
  for (const [source,cx] of [[a,80],[b,240]] as const) {
    for (let sy=76;sy<164;sy++) for (let sx=116;sx<204;sx++) {
      if ((sx-160)**2+(sy-120)**2>44**2) continue;
      const x=sx-160+cx, y=sy;
      const si=(sy*320+sx)*4, di=(y*320+x)*4;
      frame[di]=source[si]!; frame[di+1]=source[si+1]!; frame[di+2]=source[si+2]!;
    }
  }
  const points = new MarkerDetector().detectAll(frame);
  assert.equal(points.length,2);
  assert.deepEqual(new Set(points.map(p=>p.weaponId)),new Set(['chevalier_sword','soulsucker_sword']));
  const detector = new MarkerDetector();
  const original=frame.slice();
  assert.equal(detector.detectAll(frame).length, 2);
  assert.deepEqual(frame,original,'multi-marker scan must not change the caller’s camera frame');
  assert.equal(detector.detectAll(frame).length,2,'reusing the detector must not retain masked pixels');
  assert.equal(detector.metrics.detections, 2);
  assert.ok(detector.metrics.pixelsScanned >= 320 * 240 * 3,
    'finding two markers requires at least two candidate scans and a final empty scan');
});

test('detection thresholds and bounded results are configurable and expose scan cost', () => {
  const frame = codedImage('chevalier_sword');
  const strict = new MarkerDetector(320,240,{ minContrast: 250 });
  assert.equal(strict.detect(frame),null);
  const bounded = new MarkerDetector(320,240,{ maxResults: 1 });
  assert.equal(bounded.detectAll(frame,4).length,1);
  assert.ok(bounded.metrics.pixelsScanned === 320*240);
  assert.ok(bounded.metrics.durationMs >= 0);
  const disabled = new MarkerDetector(320,240,{ maxResults: 0 });
  assert.deepEqual(disabled.detectAll(frame), []);
  assert.equal(disabled.metrics.pixelsScanned, 0);
  const damagedCode = codedImage('chevalier_sword');
  for (let y = 98; y <= 102; y++) for (let x = 178; x <= 182; x++) {
    if ((x - 180) ** 2 + (y - 100) ** 2 > 4) continue;
    const i = (y * 320 + x) * 4;
    damagedCode[i] = damagedCode[i + 1] = damagedCode[i + 2] = 230;
  }
  const uncertain = new MarkerDetector(320,240,{ minCodeConfidence: 0.85 }).detect(damagedCode);
  assert.ok(uncertain);
  assert.equal(uncertain.weaponId, undefined);
  assert.equal(uncertain.confidence, 0.35);
  const permissive = new MarkerDetector().detect(damagedCode);
  assert.equal(permissive?.weaponId, undefined,
    'a damaged identity code must not be guessed as a weapon');
});

test('camera pixels detect printed rings across scales and mirror only the preview position', () => {
  const detector = new MarkerDetector();
  for (const [rx, ry] of [[12,12],[17,19],[22,18],[28,28]]) {
    const point = detector.detect(image(239, 109, rx, ry));
    assert.ok(point, rx + ' x ' + ry);
    assert.ok(Math.abs(point.x - 0.25) < 0.01 && Math.abs(point.y - 109/240) < 0.01);
    assert.ok((point.aspectRatio ?? 0) > 0.65 && (point.aspectRatio ?? 1) <= 1);
  }
  assert.equal(detector.detect(image(95, 35, 30, 30, true)), null);
  const unmarkedRing = detector.detect(image(160, 120, 44, 44));
  assert.ok(unmarkedRing);
  assert.equal(unmarkedRing.weaponId, undefined);
  assert.equal(unmarkedRing.confidence, 0.35);
  assert.equal(detector.detect(new Uint8ClampedArray(320 * 240 * 4)), null);
});

test('marker tracking preserves hand and weapon identity through brief occlusion, then expires it', () => {
  const tracker = new MarkerTracker({ lossGraceMs: 220 });
  const grip = { x: 0.48, y: 0.5, confidence: 0.95 };
  const initial = tracker.update({ x: 0.46, y: 0.5, radius: 0.04,
    weaponId: 'soulsucker_sword', confidence: 0.9 }, grip, null, 100);
  assert.equal(initial?.side, 'left');
  const held = tracker.update(null, null, null, 280);
  assert.equal(held?.side, 'left');
  assert.equal(held?.weaponId, 'soulsucker_sword');
  assert.equal(held?.swing, false);
  assert.equal(tracker.update(null, null, null, 501), null);
});

test('marker angle filtering takes the short path across the zero-radian wrap', () => {
  const tracker = new MarkerTracker();
  const grip = { x: 0.5, y: 0.5, confidence: 0.95 };
  tracker.update({ x: 0.49, y: 0.5, radius: 0.04, rotation: 6.2 }, grip, null, 0);
  const smoothed = tracker.update({ x: 0.49, y: 0.5, radius: 0.04, rotation: 0.05 }, grip, null, 100);
  assert.ok(smoothed?.rotation !== undefined);
  assert.ok(smoothed.rotation >= 0 && smoothed.rotation < Math.PI * 2);
  assert.ok(Math.abs(Math.atan2(Math.sin(smoothed.rotation - 0.05),
    Math.cos(smoothed.rotation - 0.05))) < 0.1);
});

test('marker association keeps anatomical hand identity through a wrist crossing and switches after clear separation', () => {
  const tracker = new MarkerTracker();
  const marker = (x: number) => ({ x, y: 0.5, radius: 0.04, weaponId: 'chevalier_sword' as const });
  const grip = (x: number) => ({ x, y: 0.5, confidence: 0.95 });
  assert.equal(tracker.update(marker(0.40), grip(0.42), grip(0.65), 0)?.side, 'left');
  assert.equal(tracker.update(marker(0.48), grip(0.49), grip(0.51), 50)?.side, 'left');
  assert.equal(tracker.update(marker(0.50), grip(0.49), grip(0.51), 100)?.side, 'left');
  assert.equal(tracker.update(marker(0.59), grip(0.66), grip(0.60), 150)?.side, 'right');
});

test('joint marker assignment avoids greedy loss and respects recent identity',()=>{
  const a={x:0.40,y:0.5,radius:0.04,weaponId:'chevalier_sword' as const,confidence:0.95};
  const b={x:0.65,y:0.5,radius:0.04,weaponId:'soulsucker_sword' as const,confidence:0.95};
  const grip=(x:number)=>({x,y:0.5,confidence:0.95});
  const pair=associateMarkers([a,b],grip(0.51),grip(0.20));
  assert.equal(pair.left,b);assert.equal(pair.right,a);
  const closeA={...a,x:0.48},closeB={...b,x:0.52};
  const crossing=associateMarkers([closeB,closeA],grip(0.51),grip(0.49),{left:a.weaponId,right:b.weaponId});
  assert.equal(crossing.left,closeA);assert.equal(crossing.right,closeB);
  assert.deepEqual(associateMarkers([closeA],grip(0.49),grip(0.47)),{left:null,right:null});
  assert.equal(associateMarkers([closeA],grip(0.49),grip(0.47),{left:a.weaponId}).left,closeA);
  const transfer=associateMarkers([a,b],grip(0.65),grip(0.4),{left:a.weaponId,right:b.weaponId});
  assert.equal(transfer.left,b);assert.equal(transfer.right,a);
});

for (const side of ['left', 'right'] as const) {
  test(side + ' weapon requires stable registration, releases after loss and rejects ambiguous grips', () => {
    const tracker = new MarkerTracker();
    const hand = { x: 0.5, y: 0.5, confidence: 0.96 };
    const sample = (time: number, x: number) => tracker.update({ x, y: 0.4, radius: 0.05 },
      side === 'left' ? hand : null, side === 'right' ? hand : null, time);
    assert.equal(sample(0, 0.4)?.side, side);
    assert.equal(sample(100, 0.4)?.swing, false);
    assert.equal(sample(150, 0.48)?.swing, true);
    assert.equal(sample(195, 0.55)?.swing, false);
    assert.equal(sample(240, 0.6)?.swing, false);
    assert.equal(tracker.update(null, null, null, 300)?.swing, false);
    assert.equal(tracker.update(null, null, null, 521), null);
    assert.equal(sample(576, 0.45)?.swing, false);
    const ambiguous = tracker.update({ x: 0.5, y: 0.5, radius: 0.05 }, hand, hand, 631);
    assert.equal(ambiguous?.side, side);
    assert.equal(ambiguous?.swing, false);
  });
}
