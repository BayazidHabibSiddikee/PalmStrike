import assert from 'node:assert/strict';
import { test } from 'node:test';

test('landmark processing keeps anatomical hand motion separate and releases ambiguous tracking', async () => {
  const globals = globalThis as any;
  const oldWindow = globals.window;
  const oldDocument = globals.document;
  globals.window = { location: { href: 'http://localhost/' } };
  globals.document = { createElement: () => ({ getContext: () => null }) };
  try {
    const { GestureEngine } = await import('../src/gestureEngine.ts');
    const { MoveType } = await import('../src/types.ts');
    const actions: string[] = [];
    const engine = new GestureEngine((move, edge) => { if (edge) actions.push(move); }, () => {});
    (engine as any).classifyPose = () => ({ pose: 'fist', curlRatio: 1 });
    const landmarks = (x: number) => Array.from({ length: 21 }, (_, i) => ({
      x: i === 0 ? x - 0.04 : x, y: i === 0 ? 0.72 : 0.65, z: 0,
    }));
    const frame = (leftX: number, rightX: number, labels = ['Right', 'Left']) => ({
      landmarks: [landmarks(leftX), landmarks(rightX)],
      handedness: labels.map(categoryName => [{ categoryName, score: 0.95 }]),
    });
    const process = (result: unknown, time: number) => (engine as any).processLandmarks(result, time);
    process(frame(0.7, 0.3), 1000);
    process(frame(0.6, 0.3), 1050);
    let snapshot = engine.getSnapshot();
    assert.ok(snapshot.trackedHands.left?.valid && snapshot.trackedHands.right?.valid);
    assert.ok(snapshot.trackedHands.left.position.x > 0.3);
    assert.equal(snapshot.trackedHands.right.velocity.x, 0);
    assert.deepEqual(actions, [MoveType.LEFT_PUNCH]);

    process(frame(0.59, 0.3, ['Right', 'Right']), 1100);
    snapshot = engine.getSnapshot();
    assert.equal(snapshot.trackedHands.left?.valid, true);
    assert.equal(snapshot.trackedHands.right?.valid, true);
    assert.deepEqual(snapshot.trackedHands.left?.velocity, { x: 0, y: 0, z: 0 });
    assert.deepEqual(snapshot.trackedHands.right?.velocity, { x: 0, y: 0, z: 0 });
    assert.equal(snapshot.moveX, 0);
    assert.equal(snapshot.moveZ, 0);
    assert.equal(actions.length, 1);
    process(frame(0.58, 0.31, ['Right', 'Right']), 1125);
    snapshot = engine.getSnapshot();
    assert.equal(snapshot.trackedHands.left?.valid, true);
    assert.equal(snapshot.trackedHands.right?.valid, true);
    assert.deepEqual(snapshot.trackedHands.left?.velocity, { x: 0, y: 0, z: 0 });
    assert.equal(actions.length, 1);
    assert.equal(snapshot.move, MoveType.NONE);
    process({ landmarks: [], handedness: [] }, 1150);
    assert.deepEqual(engine.getSnapshot().trackedHands, { left: null, right: null });
    process(frame(0.4, 0.3), 1200);
    snapshot = engine.getSnapshot();
    assert.equal(snapshot.trackedHands.left?.velocity.x, 0);
    assert.equal(snapshot.trackedHands.right?.velocity.x, 0);
    assert.equal(actions.length, 1);
    process(frame(0.4, 0.3), 1350);
    process(frame(0.4, 0.1), 1400);
    assert.deepEqual(actions, [MoveType.LEFT_PUNCH, MoveType.RIGHT_PUNCH]);
  } finally {
    globals.window = oldWindow;
    globals.document = oldDocument;
  }
});
