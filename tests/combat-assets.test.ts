import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CombatAI } from '../src/combatAI.ts';
import { anatomicalSideFromMediaPipe, trackedHandToVrmTarget } from '../src/input/handMapping.ts';

test('unmirrored webcam labels map to stable anatomical sides', () => {
  assert.equal(anatomicalSideFromMediaPipe('Left'), 'right');
  assert.equal(anatomicalSideFromMediaPipe('Right'), 'left');
});

test('VRM hand targets stay on the correct side and within safe reach', () => {
  const hand = { position: { x: 0.5, y: 0.5, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, pose: 'fist' as const, power: 1, confidence: 1, valid: true };
  const left = trackedHandToVrmTarget('left', hand);
  const right = trackedHandToVrmTarget('right', hand);
  assert.ok(left.x > 0 && left.x <= 0.48);
  assert.ok(right.x < 0 && right.x >= -0.48);
  for (const target of [left, right]) {
    assert.ok(target.y >= 0.12 && target.y <= 0.84);
    assert.ok(target.z >= 0.18 && target.z <= 0.72);
  }
});

test('bundled humanoid library contains all runtime motion clips with bone tracks', () => {
  const glb = readFileSync(new URL('../public/animations/mixamo-humanoid.glb', import.meta.url));
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength)) as {
    animations: Array<{ name: string; channels: unknown[] }>;
  };
  const names = new Map(json.animations.map((clip) => [clip.name.toLowerCase(), clip]));
  for (const name of ['idle', 'walk', 'run', 'punch', 'slash', 'die']) {
    const clip = names.get(name);
    assert.ok(clip, `missing ${name} clip`);
    assert.ok(clip.channels.length >= 20, `${name} should animate the humanoid skeleton`);
  }
  assert.ok(readFileSync(new URL('../public/animations/kick.fbx', import.meta.url)).byteLength > 1_000_000);
});

test('high difficulty AI enters its second boss phase below half health', () => {
  const ai = new CombatAI();
  ai.reset(3);
  const decision = ai.update(1 / 60, 2, 0.49, false, false);
  assert.equal(decision.bossPhase2Triggered, true);
  assert.equal(ai.getPhase(), 2);
  assert.equal(decision.stateDuration > 0, true);
});
