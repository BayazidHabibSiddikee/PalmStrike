import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { test } from 'node:test';
import WebSocket from 'ws';

test('Node room voice routes scope signaling to authenticated room members', { timeout: 20000 }, async () => {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  const server = spawn(process.execPath, ['--import', 'tsx', '--import', './tests/fixtures/mock-realtime.ts', 'server.ts'], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production',
      REALTIME_SFU_APP_ID: 'test-app', REALTIME_SFU_BEARER_TOKEN: 'test-secret',
      REALTIME_TURN_KEY_ID: '', REALTIME_TURN_KEY_SECRET: '' }, stdio: 'ignore',
  });
  const sockets: WebSocket[] = [];
  const base = 'http://127.0.0.1:' + port;
  try {
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      if (server.exitCode !== null) throw new Error('Server exited early.');
      try { ready = (await fetch(base + '/api/health')).ok; } catch { /* starting */ }
      if (!ready) await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(ready, true);
    async function join(query: string) {
      const socket = new WebSocket('ws://127.0.0.1:' + port + '/ws/arena?' + query);
      sockets.push(socket);
      return await new Promise<Record<string, any>>((resolve, reject) => {
        socket.on('error', reject);
        socket.on('message', raw => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'joined') resolve(msg);
        });
      });
    }
    const a = await join('action=create&mode=1v1&name=A');
    const b = await join('action=join&room=' + a.roomCode + '&name=B');
    const viewer = await join('action=join&room=' + a.roomCode + '&spectate=1');
    const other = await join('action=create&mode=1v1&name=Other');
    async function request(identity: Record<string, any>, action: string, extra = {}) {
      const response = await fetch(base + '/api/voice/' + a.roomCode + '/' + action, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ playerId: identity.selfId, voiceToken: identity.voiceToken, ...extra }),
      });
      return { status: response.status, data: await response.json() as Record<string, any> };
    }
    assert.equal((await request({ ...a, voiceToken: 'wrong' }, 'join')).status, 403);
    assert.equal((await request(viewer, 'join')).status, 403);
    assert.equal((await request(other, 'join')).status, 403);
    const aj = await request(a, 'join'), bj = await request(b, 'join');
    assert.equal(aj.status, 200);
    assert.equal(bj.status, 200);
    const offer = { mid: '0', sessionDescription: { type: 'offer', sdp: 'offer' } };
    assert.equal((await request(a, 'publish', offer)).status, 200);
    assert.equal((await request(b, 'publish', offer)).status, 200);
    const participants = (await request(a, 'participants')).data.participants;
    assert.equal(participants.length, 1);
    assert.equal(participants[0].playerId, b.selfId);
    const subscribed = await request(a, 'subscribe', { publishers: participants });
    assert.equal(subscribed.data.tracks[0].sessionId, bj.data.publisherSessionId);
    assert.equal((await request(a, 'renegotiate', { sessionDescription: { type: 'answer', sdp: 'answer' } })).status, 200);
    assert.equal((await request(a, 'unsubscribe', { publisherIds: [b.selfId] })).data.removed, 1);
    assert.equal((await request(a, 'leave')).status, 200);
    assert.equal((await request(a, 'participants')).status, 409);
  } finally {
    for (const socket of sockets) socket.terminate();
    if (server.exitCode === null && server.signalCode === null) {
      server.kill('SIGTERM');
      await once(server, 'exit');
    }
  }
});
