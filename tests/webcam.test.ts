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
  ['Left', 'left', MoveType.LEFT_PUNCH],
  ['Right', 'right', MoveType.RIGHT_PUNCH],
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
    else frame(500 + i * 45, ['Left', 0.65, 0.35], ['Right', 0.35, 0.35]);
  }
  assert.deepEqual(edges, [MoveType.SPECIAL]);
});

import { FighterStyleId } from '../src/types.ts';
import { STYLE_MOTIONS } from '../src/input/handIntent.ts';

function gestures(style: FighterStyleId, sword = false) {
  const edges: MoveType[] = [];
  const engine = new GestureEngine((move, edge) => { if (edge) edges.push(move); }, () => {});
  engine.setCombatProfile(style, sword);
  function frame(now: number, ...hands: [string, number, number, number, number?, number?][]) {
    engine['processLandmarks']({
      landmarks: hands.map(([, x, y, fingers, , z = 0]) => Array.from({ length: 21 }, (_, i) => ({
        x: 1 - x, y: y + (i === 0 ? 0.1 : i % 4 === 0 ? (i >= 8 && i <= 4 + fingers * 4 ? -0.13 : 0.06) : 0),
        z, visibility: 1,
      }))),
      handedness: hands.map(([categoryName, , , , score]) => [{ categoryName, score: score ?? 0.97 }]),
    } as any, now);
    return engine.getSnapshot();
  }
  return { frame, edges, engine };
}

test('pointing, weak or missing handedness cannot become accidental fists', () => {
  for (const [label, score, fingers] of [['Left', 1, 1], ['Right', 0.2, 0], ['', 1, 0]] as const) {
    const { frame, edges } = gestures(FighterStyleId.BOXING);
    frame(0, [label, 0.1, 0.5, fingers, score]);
    const snap = frame(50, [label, 0.35, 0.5, fingers, score]);
    assert.equal(snap.leftPose, fingers === 1 ? 'point' : 'none');
    assert.deepEqual(edges, []);
  }
});

test('different styles read direction, hand shape and anatomical side from raw landmarks', () => {
  for (const [style, fingers, dx, dy, z, expected, technique] of [
    [FighterStyleId.BOXING, 0, 0.09, 0, 0, MoveType.LEFT_PUNCH, 'Left hook'],
    [FighterStyleId.BOXING, 0, 0, -0.09, 0, MoveType.LEFT_PUNCH, 'Left uppercut'],
    [FighterStyleId.KARATE, 4, 0, 0.09, 0, MoveType.LEFT_PUNCH, 'Left chop'],
    [FighterStyleId.IRON_MANTIS, 2, 0, 0, -0.04, MoveType.LEFT_PUNCH, 'Left fang'],
    [FighterStyleId.AEGIS_GUARD, 4, 0, -0.09, 0, MoveType.STRONG_GUARD, 'Left shield'],
    [FighterStyleId.TEMPEST_CRANE, 4, -0.09, 0, 0, MoveType.DODGE_LEFT, 'Left slip'],
    [FighterStyleId.CRIMSON_DRAGON, 0, 0, 0.09, 0, MoveType.LEFT_PUNCH, 'Left hammer'],
  ] as const) {
    const { frame } = gestures(style);
    frame(0, ['Left', 0.35, 0.6, fingers]);
    const snap = frame(50, ['Left', 0.35 + dx, 0.6 + dy, fingers, 1, z]);
    assert.equal(snap.move, expected, style);
    assert.equal(snap.trackedHands.left?.intent?.technique, technique);
    assert.equal(snap.trackedHands.right, null);
  }
  assert.equal(new Set(Object.values(STYLE_MOTIONS).map(m => m[1])).size, 6);
});

test('one hand guards while the other strikes even if detector order changes', () => {
  const { frame } = gestures(FighterStyleId.BOXING);
  const left: [string, number, number, number] = ['Left', 0.24, 0.55, 4];
  frame(0, left, ['Right', 0.76, 0.56, 0]);
  const snap = frame(60, ['Right', 0.65, 0.56, 0], left);
  assert.equal(snap.move, MoveType.RIGHT_PUNCH);
  assert.equal(snap.trackedHands.left?.intent?.action, MoveType.BLOCK);
  assert.equal(snap.trackedHands.right?.intent?.action, MoveType.RIGHT_PUNCH);
  assert.equal(snap.moveZ, 0);
});

test('a marker slash uses the registered hand and cannot double-fire as a punch', () => {
  for (const side of ['left', 'right'] as const) {
    const { frame, edges, engine } = gestures(FighterStyleId.BOXING, true);
    let point: {x: number; y: number; radius: number} | null = { x: 0.45, y: 0.45, radius: 0.05 };
    engine['readMarkers'] = () => point ? [point] : [];
    const label = side === 'left' ? 'Left' : 'Right';
    frame(0, [label, 0.44, 0.6, 0]);
    frame(110, [label, 0.44, 0.6, 0]);
    point.x = 0.52;
    const slash = frame(160, [label, 0.53, 0.6, 0]);
    assert.equal(slash.trackedHands[side]?.marker?.swing, true);
    point = null;
    frame(200, [label, 0.43, 0.6, 0]);
    assert.deepEqual(edges, [side === 'left' ? MoveType.LEFT_PUNCH : MoveType.RIGHT_PUNCH]);
  }
});

test('two marker identities attach to separate anatomical hands', () => {
  const { frame, engine } = gestures(FighterStyleId.BOXING, true);
  const tags = [
    { x: 0.34, y: 0.6, radius: 0.05, weaponId: 'chevalier_sword' as const, confidence: 0.9, rotation: 0.2 },
    { x: 0.66, y: 0.6, radius: 0.05, weaponId: 'soulsucker_sword' as const, confidence: 0.9, rotation: 1.1 },
  ];
  engine['readMarkers'] = () => tags;
  let snap = frame(0, ['Left', 0.34, 0.6, 0], ['Right', 0.66, 0.6, 0]);
  assert.equal(snap.trackedHands.left?.marker?.weaponId, 'chevalier_sword');
  assert.equal(snap.trackedHands.right?.marker?.weaponId, 'soulsucker_sword');
  snap = frame(100, ['Right', 0.66, 0.6, 0], ['Left', 0.34, 0.6, 0]);
  assert.equal(snap.trackedHands.left?.marker?.weaponId, 'chevalier_sword');
  assert.equal(snap.trackedHands.right?.marker?.weaponId, 'soulsucker_sword');
  tags[0].x=0.48; tags[1].x=0.52;
  snap = frame(150, ['Left', 0.51, 0.6, 0], ['Right', 0.49, 0.6, 0]);
  assert.equal(snap.trackedHands.left?.marker?.weaponId, 'chevalier_sword');
  assert.equal(snap.trackedHands.left?.marker?.side, 'left');
  assert.equal(snap.trackedHands.right?.marker?.weaponId, 'soulsucker_sword');
  assert.equal(snap.trackedHands.right?.marker?.side, 'right');
});

test('a missing frame cannot rearm a continuing punch on either side', () => {
  for (const label of ['Right', 'Left']) {
    const { frame, edges } = gestures(FighterStyleId.BOXING);
    frame(0, [label, 0.15, 0.6, 0]);
    frame(50, [label, 0.25, 0.6, 0]);
    frame(100);
    frame(350, [label, 0.45, 0.6, 0]);
    frame(400, [label, 0.55, 0.6, 0]);
    assert.equal(edges.length, 1);
    frame(450, [label, 0.55, 0.6, 0]);
    frame(500, [label, 0.65, 0.6, 0]);
    assert.equal(edges.length, 2);
  }
});

test('duplicate labels cannot invent a hand or generate a strike across crossed wrists', () => {
  const { frame, edges } = gestures(FighterStyleId.BOXING);
  const duplicate = (time: number, x: number, y: number) =>
    frame(time, ['Right', x, 0.6, 0], ['Right', y, 0.6, 0]);
  assert.equal(duplicate(0, 0.2, 0.8).handsDetected, 0);
  frame(50, ['Right', 0.2, 0.6, 0], ['Left', 0.8, 0.6, 0]);
  const tracked = duplicate(100, 0.72, 0.28);
  assert.ok(tracked.trackedHands.left!.position.x > 0.65);
  assert.equal(tracked.leftPower, 0);
  frame(150, ['Left', 0.55, 0.6, 0], ['Right', 0.45, 0.6, 0]);
  assert.equal(duplicate(200, 0.5, 0.5).handsDetected, 0);
  assert.equal(duplicate(900, 0.2, 0.8).handsDetected, 0);
  assert.deepEqual(edges, []);
});

test('ended webcam track clears tracking state and reports camera recovery status', () => {
  const { engine } = gestures(FighterStyleId.BOXING);
  const statuses: string[] = [];
  let stopped = 0;
  const stream = {} as MediaStream;
  Object.assign(engine, {
    startGeneration: 7,
    stream,
    stopPolling: () => { stopped++; },
    stopStreamOnly: () => { stopped++; },
    setStatus: (_status: string, label: string) => statuses.push(label),
  });
  engine['handleVideoTrackEnded'](stream, 7);
  assert.equal(stopped, 2);
  assert.deepEqual(statuses, ['Camera Disconnected']);
  assert.equal(engine['startGeneration'], 8);
  engine['handleVideoTrackEnded'](stream, 7);
  assert.equal(stopped, 2, 'stale ended event is ignored');
});


test('two open palms steer on confirmed frames and tracking loss immediately releases movement', () => {
  const { frame } = gestures(FighterStyleId.BOXING);
  frame(0, ['Left',0.25,0.56,4], ['Right',0.65,0.56,4]);
  for (let t=50;t<=300;t+=50) frame(t, ['Left',0.45,0.36,4], ['Right',0.85,0.36,4]);
  const active = frame(350, ['Left',0.45,0.36,4], ['Right',0.85,0.36,4]);
  assert.ok(active.moveX>0 && active.moveZ>0);
  assert.equal(active.move,MoveType.NONE);
  const loss=frame(400);
  assert.equal(loss.moveX,0);
  assert.equal(loss.moveZ,0);
});

test('a single outward open palm commands a dodge without repeating continuously', () => {
  const {frame,edges}=gestures(FighterStyleId.BOXING);
  frame(0,['Left',0.42,0.55,4]);
  const moved=frame(45,['Left',0.32,0.55,4]);
  assert.equal(moved.move,MoveType.DODGE_LEFT);
  frame(90,['Left',0.22,0.55,4]);
  assert.deepEqual(edges,[MoveType.DODGE_LEFT]);
});
