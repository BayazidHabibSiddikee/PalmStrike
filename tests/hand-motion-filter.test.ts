import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HandMotionFilter } from '../src/input/handMotionFilter.ts';

const point = (x: number, y = 0.5, z = 0) => ({ x, y, z });
const magnitude = (p: { x: number; y: number; z: number }) => Math.hypot(p.x, p.y, p.z);

test('hand motion keeps anatomical sides independent and filters velocity', () => {
  const filter = new HandMotionFilter();
  filter.update('left', point(0.2), 0);
  filter.update('right', point(0.8), 0);
  const left = filter.update('left', point(0.3), 50)!;
  const right = filter.update('right', point(0.8), 50)!;
  assert.ok(left.position.x > 0.2 && left.position.x < 0.3);
  assert.ok(left.velocity.x > 0 && left.velocity.x < 2);
  assert.equal(right.position.x, 0.8);
  assert.equal(magnitude(right.velocity), 0);
});

test('a lost hand reacquires with a bounded visual step and no fabricated velocity', () => {
  const filter = new HandMotionFilter();
  filter.update('left', point(0.1), 0);
  filter.update('left', point(0.2), 50);
  filter.miss('left', 100);
  const resumed = filter.update('left', point(0.95), 200)!;
  assert.equal(magnitude(resumed.velocity), 0);
  assert.ok(resumed.position.x < 0.5);
  const next = filter.update('left', point(0.96), 250)!;
  assert.ok(next.velocity.x > 0 && next.velocity.x < 1);
});

test('long gaps and invalid samples reacquire smoothly without stale velocity', () => {
  const filter = new HandMotionFilter();
  filter.update('right', point(0.1), 0);
  filter.update('right', point(0.2), 50);
  assert.equal(filter.update('right', point(NaN), 100), null);
  const resumed = filter.update('right', point(0.8), 800)!;
  assert.ok(resumed.position.x > 0.1 && resumed.position.x < 0.5);
  assert.equal(magnitude(resumed.velocity), 0);
  filter.reset();
  const reset = filter.update('right', point(0.1), 850)!;
  assert.equal(reset.position.x, 0.1);
  assert.equal(magnitude(reset.velocity), 0);
});

test('extended loss and duplicate timestamps cannot teleport a tracked hand', () => {
  const filter = new HandMotionFilter();
  filter.update('left', point(0.1), 0);
  filter.miss('left', 1000);
  filter.miss('left', 5000);
  const resumed = filter.update('left', point(0.95), 6000)!;
  assert.ok(resumed.position.x > 0.1 && resumed.position.x < 0.33);
  assert.equal(magnitude(resumed.velocity), 0);
  const duplicate = filter.update('left', point(0), 6000)!;
  assert.deepEqual(duplicate.position, resumed.position);
  assert.equal(magnitude(duplicate.velocity), 0);
});

test('large jumps and irregular frame intervals remain bounded', () => {
  const filter = new HandMotionFilter();
  filter.update('left', point(0), 0);
  const sample = filter.update('left', point(1, 1, 1), 20)!;
  assert.ok(magnitude(sample.velocity) <= 4);
  assert.ok(Math.hypot(sample.position.x, sample.position.y - 0.5, sample.position.z) <= 0.100001);
  const gap = filter.update('left', point(0, 0, 0), 300)!;
  assert.equal(magnitude(gap.velocity), 0);
});

test('spatially inferred hands remain smooth without generating velocity on recovery', () => {
  const filter = new HandMotionFilter();
  filter.update('left', point(0.2), 0);
  const inferred = filter.update('left', point(0.9), 50, false)!;
  assert.ok(inferred.position.x > 0.2 && inferred.position.x < 0.46);
  assert.equal(magnitude(inferred.velocity), 0);
  const recovered = filter.update('left', point(0.92), 100)!;
  assert.equal(magnitude(recovered.velocity), 0);
  const continuous = filter.update('left', point(0.94), 150)!;
  assert.ok(continuous.velocity.x > 0);
});
