// Check a local Cloudflare dev server. Never connect to a public deployment.
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const base = new URL(process.env.PALMSTRIKE_WORKER_URL || 'http://127.0.0.1:4198');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname));
const health = await fetch(new URL('/api/health', base), { signal: AbortSignal.timeout(10000) });
assert.equal(health.status, 200);
const status = await health.json();
assert.equal(status.ok, true);
assert.equal(status.backend, 'cloudflare-durable-objects');
assert.equal(status.arenaRateLimits, 'bindings');
assert.equal(typeof status.voice?.sfuConfigured, 'boolean');
assert.equal(typeof status.voice?.turnConfigured, 'boolean');

const sockets = [];
function connect(params) {
  return new Promise((resolve, reject) => {
    const url = new URL('/ws/arena', base);
    url.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
    url.search = new URLSearchParams(params);
    const socket = new WebSocket(url);
    sockets.push(socket);
    const client = { id: '', state: null, socket };
    const timer = setTimeout(() => reject(new Error('Local room connection timed out.')), 15000);
    socket.once('error', error => { clearTimeout(timer); reject(error); });
    socket.on('message', data => {
      const message = JSON.parse(data.toString());
      if (message.type === 'joined') client.id = message.selfId;
      if (message.type === 'room_state') client.state = message;
      if (client.id && client.state) { clearTimeout(timer); resolve(client); }
    });
  });
}

async function until(check, description) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for ' + description);
}

try {
  const find = () => connect({ action: 'create', anonymous: '1', mode: '1v1', gamePack: 'hand_combat', name: 'Guest', styleId: 'boxing' });
  const [a, b] = await Promise.all([find(), find()]);
  await until(() => [a,b].every(c => c.state.phase === 'fighting'), 'automatic anonymous pairing');
  assert.equal(a.state.roomCode, b.state.roomCode);
  assert.notEqual(a.id, b.id);
  for (const c of [a,b]) {
    assert.ok(c.state.countdown > 0);
    assert.deepEqual(c.state.fighters.map(f => f.id).sort(), [a.id,b.id].sort());
  }
  console.log('Two simultaneous searches matched in one duel with countdown.');
  a.socket.close();
  b.socket.close();
  const host = await connect({ action: 'create', mode: '1v1', gamePack: 'hand_combat', name: 'Local Host', styleId: 'boxing' });
  const code = host.state.code || host.state.roomCode;
  assert.ok(code);
  const guest = await connect({ action: 'join', mode: '1v1', gamePack: 'hand_combat', room: code, name: 'Local Guest', styleId: 'boxing' });
  assert.notEqual(host.id, guest.id);
  const teamHost = await connect({ action: 'create', mode: '4v4', gamePack: 'hand_combat', name: 'Team Host', styleId: 'boxing' });
  const teamCode = teamHost.state.code || teamHost.state.roomCode;
  assert.ok(teamCode);
  const team = [teamHost];
  for (let i = 1; i < 8; i++) {
    const peer = await connect({ action: 'join', mode: '4v4', gamePack: 'hand_combat',
      room: teamCode, name: 'Team ' + i, styleId: 'boxing' });
    team.push(peer);
    peer.socket.send(JSON.stringify({ type: 'ready', ready: true }));
  }
  await until(() => teamHost.state.fighters.length === 8 &&
    teamHost.state.fighters.filter(f => f.id !== teamHost.id).every(f => f.ready), 'team readiness');
  teamHost.socket.send(JSON.stringify({ type: 'start_match' }));
  await until(() => team.every(peer => peer.state?.phase === 'fighting'), '4v4 start');
  for (const peer of team) {
    assert.equal(peer.state.fighters.filter(f => f.team === 'red').length, 4);
    assert.equal(peer.state.fighters.filter(f => f.team === 'blue').length, 4);
  }
  const mover = team[1];
  const start = mover.state.fighters.find(f => f.id === mover.id);
  assert.ok(start);
  mover.socket.send(JSON.stringify({ type: 'input', moveX: 1, moveZ: 0, action: 'none', pressed: false }));
  await until(() => team.every(peer => {
    const fighter = peer.state.fighters.find(f => f.id === mover.id);
    return fighter && Math.hypot(fighter.x - start.x, fighter.z - start.z) > 0.2;
  }), '4v4 movement replication');
  console.log('Local Cloudflare health, rate limits, duel join and 4v4 replication passed.');
} finally {
  for (const socket of sockets) socket.terminate();
}
