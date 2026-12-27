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
    const frame = (leftX: number, rightX: number, labels = ['Left', 'Right']) => ({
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

    process(frame(0.59, 0.3, ['Left', 'Left']), 1100);
    snapshot = engine.getSnapshot();
    assert.equal(snapshot.trackedHands.left?.valid, true);
    assert.equal(snapshot.trackedHands.right?.valid, true);
    assert.deepEqual(snapshot.trackedHands.left?.velocity, { x: 0, y: 0, z: 0 });
    assert.deepEqual(snapshot.trackedHands.right?.velocity, { x: 0, y: 0, z: 0 });
    assert.equal(snapshot.moveX, 0);
    assert.equal(snapshot.moveZ, 0);
    assert.equal(actions.length, 1);
    process(frame(0.58, 0.31, ['Left', 'Left']), 1125);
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

    const kickActions: string[] = [];
    const kickEngine = new GestureEngine((move, edge) => { if (edge) kickActions.push(move); }, () => {});
    (kickEngine as any).classifyPose = (points: any[]) => ({ pose: points.gesturePose, curlRatio: 0.5 });
    const kickHand = (y: number, pose: string) => {
      const points: any[] = Array.from({ length: 21 }, () => ({ x: 0.68, y, z: 0 }));
      points[0] = { x: 0.64, y: y + 0.04, z: 0 };
      points[9] = { x: 0.68, y, z: 0 };
      points.gesturePose = pose;
      return points;
    };
    const kickFrame = (y: number, pose: string) => ({
      landmarks: [kickHand(y, pose)],
      handedness: [[{ categoryName: 'Left', score: 0.95 }]],
    });
    const kickProcess = (y: number, pose: string, time: number) =>
      (kickEngine as any).processLandmarks(kickFrame(y, pose), time);
    kickProcess(0.68, 'two_fingers', 2000);
    kickProcess(0.68, 'two_fingers', 2060);
    kickProcess(0.68, 'two_fingers', 2125);
    kickProcess(0.48, 'fist', 2225);
    assert.deepEqual(kickActions, [MoveType.KICK]);
    assert.equal(kickEngine.getSnapshot().move, MoveType.KICK);
    kickProcess(0.47, 'fist', 2258);
    assert.deepEqual(kickActions, [MoveType.KICK]);

    for (let t = 3100; t <= 5100; t += 200) kickProcess(0.39, 'two_fingers', t);
    assert.deepEqual(kickActions, [MoveType.KICK, MoveType.KICK], 'holding at chest height kicks once even at 5 FPS');
    kickProcess(0.39, 'neutral', 5200);
    for (let t = 5300; t <= 5700; t += 100) kickProcess(0.39, 'two_fingers', t);
    assert.deepEqual(kickActions, [MoveType.KICK, MoveType.KICK, MoveType.KICK]);

    const depthEngine = new GestureEngine(() => {}, () => {});
    (depthEngine as any).classifyPose = () => ({ pose: 'neutral', curlRatio: 0.5 });
    const palm = (scale: number) => {
      const points = Array.from({ length: 21 }, () => ({ x: 0.7, y: 0.5, z: 0 }));
      points[0] = { x: 0.7, y: 0.5 + 0.04 * scale, z: 0 };
      points[9] = { x: 0.7, y: 0.5 - 0.04 * scale, z: 0 };
      points[5] = { x: 0.7 + 0.03 * scale, y: 0.5, z: 0 };
      points[17] = { x: 0.7 - 0.03 * scale, y: 0.5, z: 0 };
      return points;
    };
    for (let i = 0; i < 30; i++) {
      (depthEngine as any).processLandmarks({
        landmarks: [palm(1 + i / 30)],
        handedness: [[{ categoryName: 'Left', score: 0.95 }]],
      }, 2000 + i * 33);
    }
    assert.ok(depthEngine.getSnapshot().trackedHands.left!.position.z > 0.15,
      'approaching the camera should move the continuous wrist target forward');
  } finally {
    globals.window = oldWindow;
    globals.document = oldDocument;
  }
});
