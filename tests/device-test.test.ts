import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceTest } from '../src/game/deviceTest.ts';
import type { GestureSnapshot } from '../src/types.ts';
import type { NormalizedInputFrame } from '../src/input/types.ts';
import type { AuthRoomSnapshot } from '../src/authoritativeClient.ts';

test('device report separates foreground cadence, gesture samples and server-observed damage without room identity', () => {
  const monitor = new DeviceTest();
  monitor.start(10);
  monitor.frame(10, 1, true);
  monitor.frame(30, 2, true);
  monitor.gesture({ timestamp: 1, handsDetected: 1 } as GestureSnapshot);
  monitor.gesture({ timestamp: 1, handsDetected: 1 } as GestureSnapshot);
  monitor.gesture({ timestamp: 2, handsDetected: 0 } as GestureSnapshot);
  monitor.input({ moveX: .5, moveZ: 0, guardHeld: true, actions: [{ pressed: true, sourceKind: 'webcam', action: 'kick' }] } as NormalizedInputFrame);
  const snapshot = { roomCode: 'SECRET', selfId: 'private-self', connected: true, phase: 'fighting', mode: '1v1', roundTransitionTimer: 0, rttMs: 30,
    fighters: [{ id: 'private-self', x: 0, z: 0, hp: 100, move: 'none', moveProgress: 0 }, { id: 'private-rival', hp: 100 }] } as AuthRoomSnapshot;
  monitor.server(snapshot);
  snapshot.fighters[0].x = 1;
  snapshot.fighters[0].move = 'kick' as AuthRoomSnapshot['fighters'][number]['move'];
  snapshot.fighters[1].hp = 85;
  monitor.server(snapshot);
  monitor.frame(50, 3, true);
  monitor.frame(60, 4, false);
  monitor.frame(1000, 50, true);
  monitor.frame(1020, 51, true);
  monitor.stop(1020);
  const report = monitor.report(1020);
  assert.equal(report.updateRatePerSecond, 50);
  assert.equal(report.webglSubmissionsPerSecond, 50);
  assert.deepEqual(report.camera, { samples: 2, samplesWithHands: 1, trackedToLostTransitions: 1 });
  assert.equal(report.input.pressedActions['webcam:kick'], 1);
  assert.equal(report.online1v1.opponent, 'human');
  assert.equal(report.online1v1.selfTravel, 1);
  assert.equal(report.online1v1.opponentHpLost, 15);
  assert.equal(report.online1v1.observedSelfMoves.kick, 1);
  assert.doesNotMatch(JSON.stringify(report), /SECRET|private-self|private-rival/);
});

test('device report stops automatically and restart clears prior samples', () => {
  const monitor = new DeviceTest();
  monitor.start(1);
  monitor.frame(1, null, true);
  monitor.frame(21, null, true);
  monitor.frame(180001, null, true);
  assert.equal(monitor.running, false);
  assert.equal(monitor.report(200000).durationSeconds, 180);
  monitor.start(200001);
  assert.equal(monitor.report(200002).updateSamples, 0);
  assert.equal(monitor.report(200002).webglSubmissionsPerSecond, null);
});
