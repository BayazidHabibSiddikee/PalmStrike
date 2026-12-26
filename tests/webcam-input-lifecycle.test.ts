import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WebcamHandProvider } from '../src/input/webcamHandProvider.ts';
import { MoveType } from '../src/types.ts';

function fixture() {
  const state = { status: 'active', snapshot: { timestamp: performance.now(), moveX: 1, moveZ: 0,
    leftPower: 1, rightPower: 0, leftPose: 'fist', rightPose: 'none', trackedHands: { left: null, right: null } } };
  const provider = new WebcamHandProvider({ getStatus: () => state.status, getSnapshot: () => state.snapshot } as any);
  return { state, provider };
}

test('stopped or frozen camera input releases guard and discards queued actions', () => {
  const { state, provider } = fixture();
  provider.pushGestureEdge(MoveType.BLOCK, false);
  assert.equal(provider.poll(0, performance.now())?.guardHeld, true);
  provider.pushGestureEdge(MoveType.LEFT_PUNCH, true);
  state.status = 'unavailable';
  assert.equal(provider.poll(0, performance.now()), null);
  state.status = 'active';
  state.snapshot.timestamp = performance.now();
  const resumed = provider.poll(0, performance.now())!;
  assert.equal(resumed.guardHeld, false);
  assert.deepEqual(resumed.actions, []);
  provider.pushGestureEdge(MoveType.STRONG_GUARD, false);
  state.snapshot.timestamp = performance.now() - 301;
  assert.equal(provider.poll(0, performance.now()), null);
  state.snapshot.timestamp = performance.now();
  assert.equal(provider.poll(0, performance.now())?.strongGuardHeld, false);
});

test('stream reset and delayed polling never replay an old gesture', () => {
  const { state, provider } = fixture();
  provider.pushGestureEdge(MoveType.RIGHT_PUNCH, true);
  provider.reset();
  assert.deepEqual(provider.poll(0, performance.now())?.actions, []);
  provider.pushGestureEdge(MoveType.LEFT_PUNCH, true);
  const now = performance.now() + 500;
  state.snapshot.timestamp = now;
  assert.deepEqual(provider.poll(0, now)?.actions, []);
  state.snapshot.timestamp = now + 1;
  assert.equal(provider.poll(0, now), null);
});
