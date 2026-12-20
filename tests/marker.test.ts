import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MarkerDetector, MarkerTracker } from '../src/input/weaponMarker.ts';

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

function codedImage(id: 'chevalier_sword' | 'soulsucker_sword', turn = 0) {
  const data = image(160, 120, 44, 44);
  const ctx = { data, cx: 160, cy: 120 };
  const dots = id === 'chevalier_sword' ? [[0,-29],[10,-27],[20,-20]] : [[0,-29],[20,-20]];
  if (id === 'soulsucker_sword') dots.push([10,-27]);
  for (const [x0,y0] of dots) {
    const x = ctx.cx + Math.round(x0*Math.cos(turn)-y0*Math.sin(turn));
    const y = ctx.cy + Math.round(x0*Math.sin(turn)+y0*Math.cos(turn));
    for (let yy=y-2; yy<=y+2; yy++) for (let xx=x-2; xx<=x+2; xx++) {
      if ((xx-x)**2+(yy-y)**2 <= 4) ctx.data[(yy*320+xx)*4] = ctx.data[(yy*320+xx)*4+1] = ctx.data[(yy*320+xx)*4+2] = id === 'soulsucker_sword' && x0 === 10 ? 230 : 20;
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
      assert.equal(point.weaponId, id);
      assert.ok((point.confidence ?? 0) >= 0.7);
      assert.ok(Math.abs(Math.sin((point.rotation ?? 0)-angle)) < 0.3, `${id} expected ${angle}, got ${point.rotation}`);
    }
  }
});

test('camera pixels detect printed rings across scales and mirror only the preview position', () => {
  const detector = new MarkerDetector();
  for (const [rx, ry] of [[12,12],[17,19],[22,18],[28,28]]) {
    const point = detector.detect(image(239, 109, rx, ry));
    assert.ok(point, rx + ' x ' + ry);
    assert.ok(Math.abs(point.x - 0.25) < 0.01 && Math.abs(point.y - 109/240) < 0.01);
  }
  assert.equal(detector.detect(image(95, 35, 30, 30, true)), null);
  assert.equal(detector.detect(new Uint8ClampedArray(320 * 240 * 4)), null);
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
    assert.equal(tracker.update(null, null, null, 500), null);
    assert.equal(sample(355, 0.45)?.swing, false);
    assert.equal(tracker.update({ x: 0.5, y: 0.5, radius: 0.05 }, hand, hand, 410), null);
  });
}
