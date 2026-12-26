import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../cloudflare/worker.js', import.meta.url), 'utf8')
  .replace('import { DurableObject } from "cloudflare:workers";', 'class DurableObject {}')
  + '\nexport { makeRoom, makeFighter, serializeRoom, restoreRoom, stepRoom };';
const api = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('online duel replays drawn rounds and records the decisive winner after recovery', () => {
  let room = api.makeRoom('ABC123', '1v1', 'hand_combat', 'red');
  for (const team of ['red', 'blue']) {
    room.fighters.set(team, api.makeFighter({ id: team, name: team }, team));
  }
  room.phase = 'fighting';
  room.roundTimer = 0.01;
  api.stepRoom(room, 0.05);
  assert.equal(room.roundDraw, true);
  room = api.restoreRoom(JSON.parse(JSON.stringify(api.serializeRoom(room))));
  api.stepRoom(room, 3);
  assert.equal(room.roundNumber, 1);
  assert.equal(room.redScore, 0);
  for (let round = 1; round <= 2; round++) {
    room.fighters.get('blue').hp = 50;
    room.roundTimer = 0.01;
    api.stepRoom(room, 0.05);
    api.stepRoom(room, 3);
    assert.equal(room.redScore, round);
    if (round === 1) {
      assert.equal(room.roundNumber, 2);
      assert.equal(room.fighters.get('blue').hp, 100);
    }
  }
  assert.equal(room.phase, 'ended');
  assert.equal(room.winnerId, 'red');
});
