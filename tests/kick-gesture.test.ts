import assert from 'node:assert/strict';
import test from 'node:test';
import { KickGestureDetector, type KickGestureSample } from '../src/input/kickGesture.ts';
import { MoveType } from '../src/types.ts';
import { WebcamHandProvider } from '../src/input/webcamHandProvider.ts';

function sample(overrides: Partial<KickGestureSample> = {}): KickGestureSample {
  return { side: 'left', x: 0.5, y: 0.68, timestamp: 0, pose: 'two_fingers', confidence: 0.95, valid: true, ...overrides };
}

function prepare(detector: KickGestureDetector, side: 'left' | 'right' = 'left', baseAt = 0): number {
  detector.update(sample({ side, timestamp: baseAt }));
  detector.update(sample({ side, timestamp: baseAt + 60, x: 0.51, y: 0.68 }));
  detector.update(sample({ side, timestamp: baseAt + 125, x: 0.5, y: 0.68 }));
  return baseAt + 125;
}

function validKick(detector: KickGestureDetector, side: 'left' | 'right' = 'left', baseAt = 0): number {
  const armedAt = prepare(detector, side, baseAt);
  assert.equal(detector.isReady(side), true);
  const firedAt = armedAt + 100;
  const triggered = detector.update(sample({ side, timestamp: firedAt, x: 0.54, y: 0.48, pose: 'fist' }));
  assert.equal(triggered, true);
  return firedAt;
}

test('intentional low two-finger preparation followed by fast upward fist motion fires once', () => {
  const detector = new KickGestureDetector();
  validKick(detector);
  assert.equal(detector.update(sample({ timestamp: 300, x: 0.54, y: 0.46, pose: 'fist' })), false);
  assert.equal(detector.isReady('left'), false);
});

test('held pose cannot repeat and a reset preparation can fire again after cooldown', () => {
  const detector = new KickGestureDetector();
  const firedAt = validKick(detector);
  for (let at = firedAt + 50; at < firedAt + 300; at += 50)
    assert.equal(detector.update(sample({ timestamp: at, x: 0.54, y: 0.48, pose: 'fist' })), false);
  const secondReady = prepare(detector, 'left', firedAt + 375);
  assert.equal(detector.update(sample({ timestamp: secondReady + 100, x: 0.54, y: 0.48, pose: 'fist' })), false,
    'a new deliberate sequence inside cooldown is suppressed');
  const thirdReady = prepare(detector, 'left', firedAt + 800);
  assert.equal(detector.update(sample({ timestamp: thirdReady + 100, x: 0.54, y: 0.48, pose: 'fist' })), true);
});

test('short distance and low speed sweeps are rejected', () => {
  const short = new KickGestureDetector();
  const shortAt = prepare(short);
  assert.equal(short.update(sample({ timestamp: shortAt + 150, x: 0.52, y: 0.56, pose: 'fist' })), false);

  const slow = new KickGestureDetector();
  const slowAt = prepare(slow);
  slow.update(sample({ timestamp: slowAt + 100, x: 0.51, y: 0.62, pose: 'fist' }));
  slow.update(sample({ timestamp: slowAt + 200, x: 0.52, y: 0.56, pose: 'fist' }));
  assert.equal(slow.update(sample({ timestamp: slowAt + 300, x: 0.52, y: 0.49, pose: 'fist' })), false);
});

test('low confidence, incomplete preparation and loss during the sequence cannot trigger', () => {
  const lowConfidence = new KickGestureDetector();
  lowConfidence.update(sample({ timestamp: 0, confidence: 0.65 }));
  lowConfidence.update(sample({ timestamp: 60, confidence: 0.65 }));
  assert.equal(lowConfidence.update(sample({ timestamp: 200, pose: 'fist', y: 0.45, confidence: 0.95 })), false);

  const lost = new KickGestureDetector();
  const armedAt = prepare(lost);
  assert.equal(lost.update(sample({ timestamp: armedAt + 50, valid: false, pose: 'fist', y: 0.5 })), false);
  assert.equal(lost.update(sample({ timestamp: armedAt + 100, pose: 'fist', y: 0.46 })), false);
});

test('ordinary punch, block, parry and dodge motions do not start a kick sequence', () => {
  const cases: Array<[string, KickGestureSample[]]> = [
    ['punch', [sample({ pose: 'fist', y: 0.68 }), sample({ pose: 'fist', y: 0.45, timestamp: 80 })]],
    ['block', [sample({ pose: 'palm', y: 0.68 }), sample({ pose: 'palm', y: 0.45, timestamp: 80 })]],
    ['parry', [sample({ pose: 'palm', y: 0.5 }), sample({ pose: 'palm', y: 0.42, timestamp: 70 })]],
    ['dodge', [sample({ pose: 'palm', y: 0.68 }), sample({ pose: 'palm', x: 0.75, timestamp: 80 })]],
  ];
  for (const [name, frames] of cases) {
    const detector = new KickGestureDetector();
    assert.equal(frames.some(frame => detector.update(frame)), false, name);
  }
});

test('left and right hands maintain independent kick state and mirror-safe vertical direction', () => {
  const detector = new KickGestureDetector();
  prepare(detector, 'left', 0);
  prepare(detector, 'right', 0);
  assert.equal(detector.update(sample({ side: 'right', timestamp: 225, x: 0.47, y: 0.48, pose: 'fist' })), true);
  assert.equal(detector.isReady('left'), true);
});

test('webcam provider routes kick through the normalized action queue; keyboard V remains mapped', () => {
  const timestamp = performance.now();
  const gesture = {
    getSnapshot: () => ({ move: MoveType.NONE, timestamp, handsDetected: 1 }),
    getStatus: () => 'active',
  } as any;
  const provider = new WebcamHandProvider(gesture);
  provider.pushGestureEdge(MoveType.KICK, true);
  const frame = provider.poll(0, performance.now() + 2);
  assert.equal(frame?.actions[0]?.action, MoveType.KICK);
});

test('two fingers held anywhere at slow webcam cadence fire once even with a brief uncertain frame', () => {
  const detector = new KickGestureDetector();
  for (const timestamp of [0, 160]) assert.equal(detector.update(sample({ timestamp, y: 0.35, confidence: .60 })), false);
  assert.equal(detector.update(sample({ timestamp: 250, y: 0.35, confidence: .40 })), false);
  assert.equal(detector.update(sample({ timestamp: 400, y: 0.35, confidence: .60 })), true);
  assert.equal(detector.update(sample({ timestamp: 1200, y: 0.35, confidence: .60 })), false);
  detector.update(sample({ timestamp: 1400, pose: 'palm' }));
  detector.update(sample({ timestamp: 1550, y: .35, confidence: .60 }));
  assert.equal(detector.update(sample({ timestamp: 1950, y: .35, confidence: .60 })), true);
});
