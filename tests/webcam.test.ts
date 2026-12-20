import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MoveType } from '../src/types.ts';

// Only stub the capture surfaces. Replay raw frames through the actual
// classifier, velocity estimator, gesture callbacks and telemetry.
Object.assign(globalThis, {
  window: { location: { href: 'http://localhost/' } },
  document: { createElement: () => ({ getContext: () => null }) },
});
const { GestureEngine } = await import('../src/gestureEngine.ts');

function replay() {
  const edges: MoveType[] = [];
  const engine = new GestureEngine((move, edge) => { if (edge) edges.push(move); }, () => {});
  function frame(now: number, ...hands: [string, number, number][]) {
    engine['processLandmarks']({
      landmarks: hands.map(([, x, y]) => Array.from({ length: 21 }, (_, i) => ({
        x, y: y + (i === 0 ? 0.1 : i % 4 === 0 ? 0.06 : 0), z: 0, visibility: 1,
      }))),
      handedness: hands.map(([categoryName]) => [{ categoryName, score: 0.98 }]),
    } as any, now);
    return engine.getSnapshot();
  }
  return { frame, edges };
}

for (const [label, side, punch] of [
  ['Right', 'left', MoveType.LEFT_PUNCH],
  ['Left', 'right', MoveType.RIGHT_PUNCH],
] as const) {
  test('raw camera sweep triggers one anatomical ' + side + ' punch until rearmed', () => {
    const { frame, edges } = replay();
    for (let i = 0; i < 11; i++) {
      const sample = frame(500 + i * 45, [label, 0.2 + i * 0.05, 0.6]);
      assert.equal(sample.trackedHands[side]?.pose, 'fist');
      assert.equal(sample.trackedHands[side === 'left' ? 'right' : 'left'], null);
    }
    assert.deepEqual(edges, [punch]);
    frame(995, [label, 0.7, 0.6]);
    frame(1040, [label, 0.55, 0.6]);
    assert.deepEqual(edges, [punch, punch]);
    frame(1300);
    const restored = frame(1345, [label, 0.1, 0.6]);
    assert.equal(restored.trackedHands[side]?.power, 0);
    assert.deepEqual(edges, [punch, punch]);
  });
}

test('holding a special pose through a dropped frame emits a single special', () => {
  const { frame, edges } = replay();
  for (let i = 0; i < 20; i++) {
    if (i === 8) frame(500 + i * 45);
    else frame(500 + i * 45, ['Right', 0.65, 0.35], ['Left', 0.35, 0.35]);
  }
  assert.deepEqual(edges, [MoveType.SPECIAL]);
});
