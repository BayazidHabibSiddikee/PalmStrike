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
  for (let i = 0; i < 60; i++) api.stepRoom(room, 0.05);
  await send(0, 'select_weapon', { weaponId: 'chevalier_sword' });
  await send(0, 'input', { action: 'right_punch', pressed: true, damage: 999 });
  const weapon = WEAPONS.soulsucker_sword;
  const attacker = room.fighters.get('p0');
  const victim = room.fighters.get('p1');
  assert.ok(Math.abs(attacker.moveDur - 0.4 / weapon.attackSpeedMultiplier) < 1e-6);
  victim.z = attacker.z - 1.65;
  for (let i = 0; i < 6; i++) api.stepRoom(room, 0.05);
  assert.equal(victim.hp, 100 - Math.round(12 * weapon.damageMultiplier));
});

test('Worker rejects long-gap hits and enforces authoritative stamina and kick range', async () => {
  const { room, send } = fixture();
  for (let i = 1; i < room.fighters.size; i++) await send(i, 'ready', { ready: true });
  await send(0, 'start_match');
  for (let i = 0; i < 60; i++) api.stepRoom(room, 0.05);
  const attacker = room.fighters.get('p0');
  const victim = room.fighters.get('p1');
  victim.z = attacker.z - 3.2;
  await send(0, 'input', { action: 'right_punch', pressed: true, damage: 99999 });
  assert.equal(attacker.stamina, 91);
  for (let i = 0; i < 10; i++) api.stepRoom(room, 0.05);
  assert.equal(victim.hp, 100);

  attacker.move = 'none'; attacker.moveTimer = 0; attacker.hitDone = true;
  attacker.stamina = 100;
  victim.z = attacker.z - 1.8;
  await send(0, 'input', { action: 'kick', pressed: true });
  assert.equal(attacker.move, 'kick');
  assert.equal(attacker.stamina, 84);
  for (let i = 0; i < 12; i++) api.stepRoom(room, 0.05);
  assert.ok(victim.hp < 100, 'kick capsule connects inside its documented 1.5m reach plus 0.46m hurt radius');
});

test('Worker drains held guard, releases it at zero stamina and restores stamina after release', async () => {
  const { room, send } = fixture();
  for (let i = 1; i < room.fighters.size; i++) await send(i, 'ready', { ready: true });
  await send(0, 'start_match');
  for (let i = 0; i < 60; i++) api.stepRoom(room, 0.05);
  const fighter = room.fighters.get('p0');
  await send(0, 'input', { blocking: true });
  for (let i = 0; i < 20; i++) api.stepRoom(room, 0.05);
  assert.ok(Math.abs(fighter.stamina - 82) < 1e-8);
  await send(0, 'input', { blocking: false });
  api.stepRoom(room, 0.25);
  assert.ok(Math.abs(fighter.stamina - 87.5) < 1e-8);
  await send(0, 'input', { strongGuard: true });
  for (let i = 0; i < 120; i++) {
    api.stepRoom(room, 0.05);
    if (!fighter.strongGuard) break;
  }
  assert.equal(fighter.strongGuard, false);
  assert.equal(fighter.exhausted, true);
  await send(0, 'input', { strongGuard: true });
  assert.equal(fighter.strongGuard, false, 'exhaustion cannot restart blocking before recovery');
});

test('Worker migrates persisted fighters created before stamina fields existed', () => {
  const { room } = fixture();
  const legacy = JSON.parse(JSON.stringify(api.serializeRoom(room)));
  for (const fighter of legacy.fighters) { delete fighter.stamina; delete fighter.exhausted; }
  const restored = api.restoreRoom(legacy);
  assert.equal(restored.fighters.get('p0').stamina, 100);
  assert.equal(restored.fighters.get('p0').exhausted, false);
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

test('Worker reserves interrupted fighters across persistence and rotates reconnect credentials', async () => {
  const { hub, room, clients, send } = fixture('1v1', 2);
  const alarms: number[] = [];
  hub.ctx = { waitUntil() {}, storage: { async setAlarm(time: number) { alarms.push(time); } } };
  clients[0].resumeToken = 'a'.repeat(64);
  await send(1, 'ready', { ready: true });
  await send(0, 'start_match');
  const fighter = room.fighters.get('p0');
  fighter.hp = 63;
  fighter.inputX = 1;
  fighter.blocking = true;
  fighter.move = 'right_punch';
  fighter.moveTimer = 0.2;
  fighter.moveDur = 0.4;
  fighter.hitDone = false;
  await hub.reserveClient(clients[0]);
  assert.equal(fighter.inputX, 0);
  assert.equal(fighter.blocking, false);
  assert.equal(fighter.move, 'right_punch');
  assert.equal(fighter.moveTimer, 0.2);
  assert.equal(fighter.hitDone, true);
  assert.equal(room.clients.has('p0'), false);
  assert.equal(room.reservations.has('p0'), true);
  assert.equal(alarms.length, 1);

  const restored = api.restoreRoom(JSON.parse(JSON.stringify(api.serializeRoom(room))));
  assert.equal(restored.reservations.get('p0').conn.resumeToken, 'a'.repeat(64));
  assert.equal(restored.fighters.get('p0').hp, 63);
  hub.room = restored;
  hub.ctx.getWebSockets = () => [{
    readyState: 1,
    deserializeAttachment: () => ({ id: 'p1', name: 'Player 1', spectator: false }),
    send() {},
  }];
  await hub.restoreLiveConnections();
  assert.equal(restored.fighters.has('p0'), true);
  assert.equal(restored.hostId, 'p0');
  hub.restoreLiveConnections = async () => {};
  hub.persistRoom = async () => {};
  hub.updateDirectory = async () => {};
  hub.removeFromDirectory = async () => {};

  const messages: any[] = [];
  const server = { readyState: 1, serializeAttachment() {}, send(raw: string) { messages.push(JSON.parse(raw)); } };
  hub.ctx.acceptWebSocket = () => {};
  const originalPair = (globalThis as any).WebSocketPair;
  const originalResponse = globalThis.Response;
  (globalThis as any).WebSocketPair = class { 0 = {}; 1 = server; };
  (globalThis as any).Response = class extends originalResponse {
    constructor(body: any, init: any) {
      if (init?.status === 101) return { status: 101, headers: new Headers(init.headers) } as any;
      super(body, init);
    }
  };
  try {
    const request = (token: string) => new Request('https://unit.test/ws/arena?action=join&room=ABC123', {
      headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'ps-resume.' + token },
    });
    assert.equal((await hub.fetch(request('b'.repeat(64)))).status, 403);
    assert.equal((await hub.fetch(request(''))).status, 403);
    const response = await hub.fetch(request('a'.repeat(64)));
    assert.equal(response.status, 101);
    assert.equal(messages[0].selfId, 'p0');
    assert.notEqual(messages[0].resumeToken, 'a'.repeat(64));
    assert.equal(restored.fighters.get('p0').hp, 63);
    assert.equal(restored.reservations.size, 0);
    assert.equal((await hub.fetch(request('a'.repeat(64)))).status, 403);
  } finally {
    (globalThis as any).WebSocketPair = originalPair;
    globalThis.Response = originalResponse;
  }
});

test('Worker expires a reserved fighter and resolves the forfeit', async () => {
  const { hub, room, clients, send } = fixture('1v1', 2);
  hub.ctx = { waitUntil() {}, storage: { async setAlarm() {} } };
  clients[0].resumeToken = 'c'.repeat(64);
  await send(1, 'ready', { ready: true });
  await send(0, 'start_match');
  await hub.reserveClient(clients[0]);
  room.reservations.get('p0').expiresAt = 0;
  hub.ready = Promise.resolve();
  hub.restoreLiveConnections = async () => {};
  await hub.alarm();
  assert.equal(room.fighters.has('p0'), false);
  assert.equal(room.phase, 'ended');
  assert.match(room.winnerText, /FORFEIT/);
});

test('team respawns avoid occupied slots and clear stale input and guard state', () => {
  const { room } = fixture('4v4', 8);
  room.phase = 'fighting';
  room.roundTimer = 100;
  for (const fighter of room.fighters.values()) {
    fighter.ko = true;
    fighter.respawnTimer = 100;
  }
  const enemy = room.fighters.get('p1');
  enemy.ko = false;
  enemy.x = -2.1;
  enemy.z = 2.5;
  const first = room.fighters.get('p0'), second = room.fighters.get('p2');
  for (const fighter of [first, second]) {
    Object.assign(fighter, { respawnTimer: 0.01, hp: 0, blocking: true, strongGuard: true,
      parryTimer: 1, dodgeTimer: 1, hitstunTimer: 1, inputX: 1, inputZ: 1, vx: 2, vz: 2 });
  }
  api.stepRoom(room, 0.05);
  for (const fighter of [first, second]) {
    assert.equal(fighter.ko, false);
    assert.equal(fighter.hp, fighter.maxHp);
    assert.equal(fighter.blocking, false);
    assert.equal(fighter.strongGuard, false);
    assert.equal(fighter.inputX, 0);
    assert.equal(fighter.hitstunTimer, 0);
    assert.ok(Math.hypot(fighter.x - enemy.x, fighter.z - enemy.z) > 1.2);
    assert.ok(Math.hypot(fighter.x, fighter.z) < 5.6);
  }
  assert.ok(Math.hypot(first.x - second.x, first.z - second.z) > 1.2);
});

test('anonymous duel persists and only the rival receives rate-limited fighting chat', async () => {
  const { room, send, snapshots } = fixture();
  room.anonymous = true;
  assert.equal(api.restoreRoom(api.serializeRoom(room)).anonymous, true);
  await send(0, 'quick_chat', { text: 'Nice hit!' });
  assert.equal(snapshots.length, 0);
  room.phase = 'fighting';
  await send(2, 'quick_chat', { text: 'Nice hit!' });
  await send(0, 'quick_chat', { text: '<script>' });
  await send(0, 'quick_chat', { text: 'Nice hit!' });
  await send(0, 'quick_chat', { text: 'Well played!' });
  assert.deepEqual(snapshots, [{ type: 'quick_chat', text: 'Nice hit!' }]);
});

test('duel media requires two distinct fighter grants and ends on withdrawal', async () => {
  const { room, send, snapshots } = fixture();
  room.phase = 'fighting';
  const signal = (i:number, op:string, id = '') => send(i,'duel_video',{op,id,data:'/9j/AAAA'});
  await signal(2,'request');
  assert.equal(snapshots.length,0);
  await signal(0,'request');
  const id = room.videoCall.id;
  snapshots.length = 0;
  await signal(0,'accept',id);
  await signal(2,'accept',id);
  await signal(0,'frame',id);
  assert.equal(snapshots.length,0);
  await signal(1,'accept',id);
  assert.equal(snapshots.length,2);
  assert.equal(api.serializeRoom(room).videoCall,undefined);
  snapshots.length=0;
  await signal(2,'frame',id);
  await signal(1,'frame','old');
  await signal(0,'frame',id);
  assert.equal(snapshots.length,1);
  await signal(1,'stop',id);
  snapshots.length=0;
  await signal(1,'audio',id);
  assert.equal(snapshots.length,0);
  assert.equal(room.videoCall,undefined);
});

test('declining a video invite clears the pending call', async () => {
  const {room,send}=fixture();
  room.phase='fighting';
  await send(0,'duel_video',{op:'request'});
  await send(1,'duel_video',{op:'stop',id:room.videoCall.id});
  assert.equal(room.videoCall,undefined);
});

test('empty anonymous duel gets a visible unranked hard bot that closes and deals damage', async () => {
  const {room,hub}=fixture('1v1',1);
  room.clients.delete('p1');
  room.gamePack='hand_combat';
  await hub.fillEmptyDuel(room);
  assert.equal(room.fighters.size,1);
  room.anonymous=true;
  await hub.fillEmptyDuel(room);
  assert.equal(room.phase,'fighting');
  const player=room.fighters.get('p0');
  const hp=player.hp;
  const bot=room.fighters.get('bot-hard');
  assert.equal(bot.name,'Riven');
  assert.equal(room.countdown,3);
  await hub.handleMessage(room.clients.get('p0'),JSON.stringify({type:'input',action:'kick',pressed:true}));
  assert.equal(player.move,'none');
  for(const expected of [2,1,0]) {
    for(let i=0;i<20;i++) api.stepRoom(room,0.05);
    assert.equal(room.countdown,expected);
    assert.equal(room.roundTimer,99);
    assert.equal(player.hp,hp);
    assert.equal(bot.stamina,100);
  }
  let minimumStamina=100, attacks=0, lastMove='none';
  for(let i=0;i<120;i++) {
    api.stepRoom(room,0.05);
    minimumStamina=Math.min(minimumStamina,bot.stamina);
    if(bot.move!=='none' && lastMove==='none') attacks++;
    lastMove=bot.move;
  }
  assert.ok(player.hp<hp);
  assert.ok(minimumStamina<100);
  assert.ok(attacks>=1 && attacks<=8, 'bot leaves recovery windows');
  assert.equal(await hub.recordMatch(room),true);
});

test('second player takes priority over bot timeout',async()=>{
  const {room,hub}=fixture();
  room.anonymous=true;
  await hub.fillEmptyDuel(room);
  assert.equal(room.phase,'lobby');
  assert.equal(room.fighters.has('bot-hard'),false);
});

test('authoritative footwork accelerates, stops and stays inside the ring', () => {
  const {room}=fixture();
  room.phase='fighting';
  const a=room.fighters.get('p0'), b=room.fighters.get('p1');
  a.x=0; a.z=0; a.yaw=0; b.x=0; b.z=4;
  a.inputZ=1;
  api.stepRoom(room,0.05);
  assert.ok(a.z>0 && a.z<3.1*0.05);
  const first=a.z;
  api.stepRoom(room,0.05);
  assert.ok(a.z-first>first);
  a.inputZ=0;
  for(let i=0;i<20;i++) api.stepRoom(room,0.05);
  assert.ok(Math.hypot(a.walkX,a.walkZ)<0.001);
  a.inputZ=-1;
  for(let i=0;i<100;i++) api.stepRoom(room,0.05);
  assert.ok(Math.hypot(a.x,a.z)<=5.6+1e-6);
});

test('Worker expires held human movement and guard after 500ms without input', async () => {
  const { room, send } = fixture();
  await send(1, 'ready', { ready: true });
  await send(0, 'start_match');
  for (let i = 0; i < 60; i++) api.stepRoom(room, 0.05);
  await send(0, 'input', { moveX: 1, moveZ: -1, blocking: true });
  const fighter = room.fighters.get('p0');
  const expires = fighter.inputExpiresAt;
  api.stepRoom(room, 0.05, expires - 1);
  assert.equal(fighter.inputX, 1);
  assert.equal(fighter.blocking, true);
  api.stepRoom(room, 0.05, expires);
  assert.equal(fighter.inputX, 0);
  assert.equal(fighter.inputZ, 0);
  assert.equal(fighter.blocking, false);
  await send(0, 'input', { moveZ: 1, strongGuard: true });
  assert.equal(fighter.inputZ, 1);
  assert.equal(fighter.strongGuard, true);
  const restored = api.restoreRoom(api.serializeRoom(room)).fighters.get('p0');
  assert.equal(restored.inputZ, 0);
  assert.equal(restored.strongGuard, false);
});

test('voice-only consent grants audio but never camera frames', async () => {
  const {room,send,snapshots}=fixture();
  room.phase='fighting';
  await send(0,'duel_video',{op:'request',mode:'voice'});
  const id=room.videoCall.id;
  assert.equal(snapshots.at(-1).mode,'voice');
  await send(1,'duel_video',{op:'accept',id,mode:'video'});
  assert.equal(snapshots.at(-1).mode,'voice');
  snapshots.length=0;
  await send(0,'duel_video',{op:'frame',id,data:'/9j/AAAA'});
  assert.equal(snapshots.length,0);
  await send(0,'duel_video',{op:'audio',id,data:'AAAA'});
  assert.equal(snapshots.length,1);
  assert.equal(snapshots[0].op,'audio');
});

test('custom 1v1 starts at three, rejects early input and freezes the combat clock', async () => {
  const { room, send, snapshots } = fixture();
  await send(1, 'ready', { ready: true });
  await send(0, 'start_match');
  const fighter = room.fighters.get('p0');
  const initial = { x: fighter.x, z: fighter.z, hp: fighter.hp, stamina: fighter.stamina };
  assert.equal(snapshots.at(-1).countdown, 3);
  await send(0, 'input', { action: 'kick', pressed: true, moveX: 1, blocking: true });
  assert.equal(fighter.move, 'none');
  for (const expected of [2, 1, 0]) {
    for (let i = 0; i < 20; i++) api.stepRoom(room, 0.05);
    assert.equal(room.countdown, expected);
    assert.equal(room.roundTimer, 99);
    assert.deepEqual({ x: fighter.x, z: fighter.z, hp: fighter.hp, stamina: fighter.stamina }, initial);
  }
  await send(0, 'input', { action: 'kick', pressed: true });
  assert.equal(fighter.move, 'kick');
});
