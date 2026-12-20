import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { WEAPONS } from '../src/platform/weaponRegistry.ts';

// Exercise the shipped Worker handlers in Node. Only the platform base class,
// durable storage, socket I/O and interval scheduler are replaced.
const source = readFileSync(new URL('../cloudflare/worker.js', import.meta.url), 'utf8')
  .replace('import { DurableObject } from "cloudflare:workers";', 'class DurableObject {} const WebSocket = { OPEN: 1 };')
  + '\nexport { makeRoom, makeFighter, serializeRoom, restoreRoom, stepRoom };';
const api = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

function fixture(mode = '1v1', count = 2) {
  const room = api.makeRoom('ABC123', mode, 'sword_duel', 'p0');
  const hub = Object.assign(Object.create(api.RoomHub.prototype), {
    room, ctx: { waitUntil() {} }, startSimulation() {}, persistRoom() {}, updateDirectory() {},
  });
  const clients = Array.from({ length: count + 1 }, (_, i) => {
    const conn = { id: 'p' + i, name: 'Player ' + i, playerId: 'id' + i, spectator: i === count,
      messageCount: 0, messageWindowStartedAt: Date.now(),
      ws: { readyState: 1, send(data: string) { snapshots.push(JSON.parse(data)); }, serializeAttachment() {} } };
    room.clients.set(conn.id, conn);
    if (!conn.spectator) room.fighters.set(conn.id, api.makeFighter(conn, i % 2 ? 'blue' : 'red'));
    return conn;
  });
  const snapshots: any[] = [];
  const send = (i: number, type: string, data = {}) => hub.handleMessage(clients[i], JSON.stringify({ type, ...data }));
  return { hub, room, clients, snapshots, send };
}

test('Worker enforces lobby weapon selection, reach, damage and attack speed', async () => {
  const { room, send, snapshots } = fixture();
  await send(2, 'ready', { ready: true });
  await send(0, 'start_match');
  assert.equal(room.phase, 'lobby');
  assert.match(snapshots.at(-1).message, /ready up/);
  await send(0, 'select_weapon', { weaponId: 'soulsucker_sword' });
  await send(0, 'select_weapon', { weaponId: 'forged', damageMultiplier: 500 });
  assert.equal(snapshots.at(-1).fighters[0].weaponId, 'soulsucker_sword');
  for (let i = 1; i < room.fighters.size; i++) await send(i, 'ready', { ready: true });
  await send(0, 'start_match');
  await send(0, 'select_weapon', { weaponId: 'chevalier_sword' });
  await send(0, 'input', { action: 'right_punch', pressed: true, damage: 999 });
  const weapon = WEAPONS.soulsucker_sword;
  const attacker = room.fighters.get('p0');
  const victim = room.fighters.get('p1');
  assert.ok(Math.abs(attacker.moveDur - 0.4 / weapon.attackSpeedMultiplier) < 1e-6);
  victim.z = attacker.z - 2.8;
  for (let i = 0; i < 6; i++) api.stepRoom(room, 0.05);
  assert.equal(victim.hp, 100 - Math.round(12 * weapon.damageMultiplier));
});

test('deployed Worker health contract reports voice configuration booleans', async () => {
  const worker = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const env = { ROOMS: { getByName: () => ({ async fetch() {
    return Response.json({ rooms: [] });
  } }) } };
  const response = await worker.default.fetch(new Request('https://unit.test/api/health'), env);
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.ok, true);
  assert.equal(typeof health.rooms, 'number');
  assert.deepEqual(health.voice, { sfuConfigured: false, turnConfigured: false });
});

test('Worker persists rematch votes, excludes spectators and clears round state', async () => {
  const { room, send, snapshots } = fixture();
  await send(2, 'ready', { ready: true });
  await send(0, 'start_match');
  assert.equal(room.phase, 'lobby');
  assert.match(snapshots.at(-1).message, /ready up/);
  for (let i = 1; i < room.fighters.size; i++) await send(i, 'ready', { ready: true });
  await send(0, 'start_match');
  const firstId = room.matchId;
  room.phase = 'ended';
  room.redScore = 2;
  room.fighters.get('p1').hp = 0;
  await send(2, 'rematch');
  await send(0, 'rematch');
  await send(0, 'rematch');
  const restored = api.restoreRoom(JSON.parse(JSON.stringify(api.serializeRoom(room))));
  assert.deepEqual([...restored.rematchVotes], ['p0']);
  assert.equal(snapshots.at(-1).rematchVotes, 1);
  assert.equal(room.phase, 'ended');
  await send(1, 'rematch');
  assert.notEqual(room.matchId, firstId);
  assert.equal(room.phase, 'fighting');
  assert.equal(room.fighters.get('p1').hp, 100);
  assert.equal(room.redScore, 0);
  assert.equal(snapshots.at(-1).rematchVotes, 0);
});

test('Worker rejects unbalanced teams and resolves the last opposing departure', async () => {
  const { hub, room, clients, send } = fixture('4v4', 8);
  await send(0, 'room_config', { mode: '1v1' });
  assert.equal(room.mode, '4v4');
  await send(1, 'switch_team', { team: 'red' });
  assert.equal(room.fighters.get('p1').team, 'blue');
  for (let i = 1; i < room.fighters.size; i++) await send(i, 'ready', { ready: true });
  await send(0, 'start_match');
  for (const i of [1, 3, 5]) await hub.detachClient(clients[i]);
  assert.equal(room.phase, 'fighting');
  await hub.detachClient(clients[7]);
  assert.equal(room.phase, 'ended');
  assert.equal(room.redScore, 8);
});

test('Royale records one surviving winner across timeouts, persistence and duplicate names', async () => {
  for (const timeout of [true, false]) {
    const { room, hub } = fixture('royale', 3);
    room.phase = 'fighting';
    room.roundTimer = timeout ? 0.01 : 30;
    for (const f of room.fighters.values()) {
      f.name = 'Same';
      f.team = 'ffa';
      f.ko = f.id === 'p0' || (!timeout && f.id === 'p2');
      f.hp = f.ko ? 0 : 100;
      f.kills = f.id === 'p0' ? 10 : f.id === 'p1' ? 3 : 1;
    }
    api.stepRoom(room, 0.05);
    assert.equal(room.phase, 'ended');
    assert.equal(room.winnerId, 'p1');
    const restored = api.restoreRoom(api.serializeRoom(room));
    assert.equal(restored.winnerId, 'p1');
    let result: any;
    hub.env = { ROOMS: { getByName: () => ({ async fetch(request: Request) {
      result = await request.json();
      return new Response('ok');
    } }) } };
    assert.ok(await hub.recordMatch(restored));
    assert.deepEqual(result.players.map((f: any) => f.outcome), ['loss', 'win', 'loss']);
  }
});
