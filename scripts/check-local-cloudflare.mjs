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
    let id = '', state;
    const timer = setTimeout(() => reject(new Error('Local room connection timed out.')), 15000);
    socket.once('error', error => { clearTimeout(timer); reject(error); });
    socket.on('message', data => {
      const message = JSON.parse(data.toString());
      if (message.type === 'joined') id = message.selfId;
      if (message.type === 'room_state') state = message;
      if (id && state) { clearTimeout(timer); resolve({ id, state }); }
    });
  });
}
try {
  const host = await connect({ action: 'create', mode: '1v1', gamePack: 'hand_combat', name: 'Local Host', styleId: 'boxing' });
  const code = host.state.code || host.state.roomCode;
  assert.ok(code);
  const guest = await connect({ action: 'join', mode: '1v1', gamePack: 'hand_combat', room: code, name: 'Local Guest', styleId: 'boxing' });
  assert.notEqual(host.id, guest.id);
  console.log('Local Cloudflare health, rate-limit bindings and two-client room join passed.');
} finally {
  for (const socket of sockets) socket.terminate();
}
