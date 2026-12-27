import assert from 'node:assert/strict';
import { test } from 'node:test';

test('tracking waits for a usable inference frame and honors cancellation', async () => {
  const globals = globalThis as any;
  const previous = globals.window;
  globals.window = { location: { href: 'http://localhost/' } };
  try {
    const { GestureEngine } = await import('../src/gestureEngine.ts');
    let attempts = 0;
    const engine = Object.assign(Object.create(GestureEngine.prototype), {
      startGeneration: 1,
      video: { readyState: 2, videoWidth: 320 },
      landmarker: { detectForVideo() {
        if (++attempts === 1) throw new Error('frame not ready');
        return { landmarks: [], handedness: [] };
      } },
    });
    const frame = await engine.firstTrackingFrame(1);
    assert.equal(attempts, 2);
    assert.deepEqual(frame.result.landmarks, []);
    await assert.rejects(engine.firstTrackingFrame(0), { name: 'AbortError' });
  } finally {
    globals.window = previous;
  }
});

test('a stalled tracker releases camera resources and clears held input', async () => {
  const globals = globalThis as any;
  const previous = globals.window;
  globals.window = { location: { href: 'http://localhost/' } };
  try {
    const { GestureEngine } = await import('../src/gestureEngine.ts');
    const events: string[] = [];
    const engine = Object.assign(Object.create(GestureEngine.prototype), {
      lastGoodFrameAt: 1000, startGeneration: 1, landmarkerDelegate: 'GPU', preferCpu: false,
      lastSnapshot: { move: 'block', moveX: 1, moveZ: 1, leftPower: 1, rightPower: 1,
        trackedHands: { left: {}, right: {} } },
      stopPolling() { events.push('poll'); },
      stopStreamOnly() { events.push('stream'); },
      closeLandmarker() { events.push('model'); },
      prevHands: { clear() {} }, handMotion: { reset() {} }, handDepth: { reset() {} }, displayLandmarks: { clear() {} },
      kickGesture: { reset() {} }, palmSteering: { reset() {} },
      leftMarkerTracker: { reset() {} }, rightMarkerTracker: { reset() {} }, calibratedMarkerTracker: { reset() {} },
      setStatus(status: string) { events.push(status); },
    });
    engine.checkTrackingHealth(6000);
    assert.deepEqual(events, []);
    engine.checkTrackingHealth(6001);
    assert.deepEqual(events, ['poll', 'stream', 'model', 'error']);
    assert.equal(engine.preferCpu, true);
    assert.equal(engine.startGeneration, 2);
    assert.deepEqual(engine.lastSnapshot.trackedHands, { left: null, right: null });
    assert.equal(engine.lastSnapshot.moveX, 0);
  } finally {
    globals.window = previous;
  }
});

test('disconnect clears held gestures and detector history before a camera restart', async () => {
  const { GestureEngine } = await import('../src/gestureEngine.ts');
  const { MoveType } = await import('../src/types.ts');
  const stream = {};
  const events: string[] = [];
  const engine = Object.assign(Object.create(GestureEngine.prototype), {
    startGeneration: 4, stream, leftArmed: false, rightArmed: false, specialHeld: true,
    lastSnapshot: { move: MoveType.BLOCK, moveX: 1, leftPower: 1, handsDetected: 2,
      trackedHands: { left: {}, right: {} } },
    stopPolling() { events.push('poll'); },
    stopStreamOnly() { events.push('stream'); },
    prevHands: { clear() {} }, handMotion: { reset() {} }, handDepth: { reset() {} }, displayLandmarks: { clear() {} },
    kickGesture: { reset() {} }, palmSteering: { reset() {} },
    leftMarkerTracker: { reset() { events.push('left'); } }, rightMarkerTracker: { reset() {} },
    calibratedMarkerTracker: { reset() {} },
    setStatus(status: string) { events.push(status); },
  });
  engine.handleVideoTrackEnded(stream, 3);
  assert.deepEqual(events, []);
  engine.handleVideoTrackEnded(stream, 4);
  assert.deepEqual(events, ['poll', 'stream', 'left', 'unavailable']);
  assert.equal(engine.startGeneration, 5);
  assert.equal(engine.lastSnapshot.move, MoveType.NONE);
  assert.equal(engine.lastSnapshot.moveX, 0);
  assert.equal(engine.lastSnapshot.handsDetected, 0);
  assert.deepEqual(engine.lastSnapshot.trackedHands, { left: null, right: null });
  assert.equal(engine.leftArmed, true);
  assert.equal(engine.rightArmed, true);
  assert.equal(engine.specialHeld, false);
});

test('startup falls back to CPU when the GPU initializes but cannot infer', async () => {
  const globals = globalThis as any;
  const previous = globals.window;
  globals.window = { location: { href: 'http://localhost/' } };
  const { FilesetResolver } = await import('@mediapipe/tasks-vision');
  const originalResolver = FilesetResolver.forVisionTasks;
  (FilesetResolver as any).forVisionTasks = async () => ({});
  try {
    const { GestureEngine } = await import('../src/gestureEngine.ts');
    const events: string[] = [];
    const stream = { getVideoTracks: () => [{ addEventListener() {}, getSettings: () => ({}) }] };
    const engine = Object.assign(Object.create(GestureEngine.prototype), {
      status: 'off', startGeneration: 0, landmarker: null, landmarkerDelegate: null, preferCpu: false,
      video: { async play() {}, videoWidth: 320, videoHeight: 240, currentTime: 1 },
      calibratedMarkerTracker: { setCalibration() {} },
      async createLandmarker(_vision: unknown, delegate: string) {
        events.push(delegate);
        return { close() { events.push('close ' + delegate); } };
      },
      async firstTrackingFrame() {
        if (this.landmarkerDelegate === 'GPU') throw new Error('GPU inference failed');
        return { result: { landmarks: [], handedness: [] }, time: 100 };
      },
      processLandmarks() { events.push('frame'); },
      setStatus(status: string) { this.status = status; },
      startPolling() { events.push('poll'); },
      stopStreamOnly() { events.push('stop'); },
    });
    await engine.start(stream);
    assert.equal(engine.status, 'active');
    assert.equal(engine.landmarkerDelegate, 'CPU');
    assert.equal(engine.preferCpu, true);
    assert.deepEqual(events, ['GPU', 'close GPU', 'CPU', 'frame', 'poll']);
  } finally {
    (FilesetResolver as any).forVisionTasks = originalResolver;
    globals.window = previous;
  }
});
