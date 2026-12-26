import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpolateAngle, RemoteMotionBuffer, type RemoteMotionSample } from '../src/game/remoteMotion.ts';
import { MoveType } from '../src/types.ts';

const pose = (x: number, yaw = 0, ko = false, id = 'other') => ({ id, x, z: 0, yaw, ko,
  move: MoveType.NONE, moveProgress: 0, blocking: false, strongGuard: false, hitstun: false });
const sample = (): RemoteMotionSample => ({ x: 0, z: 0, yaw: 0, vx: 0, vz: 0,
  move: MoveType.NONE, moveProgress: 0, blocking: false, strongGuard: false, hitstun: false, ko: false });

test('remote motion interpolates at a fixed delay with frame-independent gait velocity', () => {
  const buffer = new RemoteMotionBuffer();
  buffer.push([pose(0)], 1000, 'self');
  buffer.push([pose(0.15)], 1050, 'self');
  buffer.push([pose(0.3)], 1100, 'self');
  const out = sample();
  assert.ok(buffer.sample('other', 1100, out));
  assert.ok(Math.abs(out.x - 0.075) < 1e-6);
  assert.ok(Math.abs(out.vx - 3) < 1e-6);
  assert.ok(buffer.sample('other', 1125, out));
  assert.ok(Math.abs(out.x - 0.15) < 1e-6);
  assert.ok(Math.abs(out.vx - 3) < 1e-6);
  buffer.sample('other', 1400, out);
  assert.equal(out.x, 0.3);
  assert.equal(out.vx, 0, 'do not walk in place after the last snapshot');
});

test('rotation follows the short arc across the angle boundary', () => {
  const a = Math.PI - 0.1, b = -Math.PI + 0.1;
  assert.ok(Math.abs(interpolateAngle(a, b, 0.5) - Math.PI) < 1e-6);
});

test('respawns, teleports and reconnect gaps do not interpolate through the arena', () => {
  const buffer = new RemoteMotionBuffer(), out = sample();
  buffer.push([pose(0)], 1000, 'self');
  buffer.push([pose(5)], 1050, 'self');
  buffer.sample('other', 1060, out);
  assert.equal(out.x, 5);
  assert.equal(out.vx, 0);
  buffer.push([pose(5, 0, true)], 1100, 'self');
  buffer.push([pose(4, 0, false)], 1150, 'self');
  buffer.sample('other', 1160, out);
  assert.equal(out.x, 4);
  buffer.push([pose(3.5)], 1500, 'self');
  buffer.sample('other', 1510, out);
  assert.equal(out.x, 3.5);
  assert.equal(out.vx, 0);
});

test('duplicate snapshots do not disturb timing and departed or invalid fighters are removed', () => {
  const buffer = new RemoteMotionBuffer(), out = sample();
  const snapshot = [pose(0), pose(1, 0, false, 'self')];
  buffer.push(snapshot, 1000, 'self');
  buffer.push(snapshot, 1040, 'self');
  buffer.push([pose(0.15)], 1050, 'self');
  buffer.sample('other', 1100, out);
  assert.ok(Math.abs(out.vx - 3) < 1e-6);
  assert.equal(buffer.sample('self', 1100, out), false);
  buffer.push([pose(NaN)], 1150, 'self');
  assert.equal(buffer.sample('other', 1150, out), false);
  buffer.clear();
  assert.equal(buffer.sample('other', 1150, out), false);
});

test('action transitions and progress use the same delayed timeline as position', () => {
  const buffer = new RemoteMotionBuffer(), out = sample();
  buffer.push([pose(0)], 1000, 'self');
  buffer.push([{ ...pose(0.1), move: MoveType.LEFT_PUNCH, moveProgress: 0.2 }], 1050, 'self');
  buffer.push([{ ...pose(0.2), move: MoveType.LEFT_PUNCH, moveProgress: 0.6 }], 1100, 'self');
  buffer.sample('other', 1100, out);
  assert.equal(out.move, MoveType.NONE);
  buffer.sample('other', 1150, out);
  assert.equal(out.move, MoveType.LEFT_PUNCH);
  assert.ok(Math.abs(out.moveProgress - 0.4) < 1e-6);
  buffer.push([{ ...pose(0.3), move: MoveType.LEFT_PUNCH, moveProgress: 0.05 }], 1150, 'self');
  buffer.sample('other', 1200, out);
  assert.equal(out.moveProgress, 0.6, 'a repeated action must not interpolate backwards');
  buffer.sample('other', 1225, out);
  assert.equal(out.moveProgress, 0.05);
});
