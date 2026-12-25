import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { WebSocket } from 'ws';

test('production server closes arena connections on shutdown', { timeout: 15000 }, async () => {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let socket: WebSocket | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      child.stdout.on('data', data => {
        if (String(data).includes('Authoritative Arena Server listening')) resolve();
      });
      child.once('error', reject);
      child.once('exit', code => reject(new Error('Server exited early: ' + code)));
    });
    const health = await fetch('http://127.0.0.1:' + port + '/api/health');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(health.headers.get('permissions-policy'), 'camera=(self), microphone=(self), geolocation=()');
    socket = new WebSocket('ws://127.0.0.1:' + port + '/ws/arena');
    await once(socket, 'open');
    const closed = once(socket, 'close');
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    const [code] = await closed;
    assert.equal(code, 1001);
    const [exitCode] = await exited;
    assert.equal(exitCode, 0);
  } finally {
    socket?.terminate();
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});
