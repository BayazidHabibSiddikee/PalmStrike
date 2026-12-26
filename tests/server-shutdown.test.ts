import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('production routing distinguishes missing assets and closes arena connections on shutdown', { timeout: 15000 }, async () => {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>(resolve => reservation.close(() => resolve()));
  const staticRoot = mkdtempSync(join(tmpdir(), 'palmstrike-routing-'));
  writeFileSync(join(staticRoot, 'index.html'), '<html>PalmStrike test entry</html>');
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production', PALMSTRIKE_STATIC_ROOT: staticRoot },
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
    const origin = 'http://127.0.0.1:' + port;
    assert.equal((await fetch(origin + '/animations/missing.glb')).status, 404);
    assert.equal((await fetch(origin + '/release-availability.json')).status, 404);
    const missingApi = await fetch(origin + '/api/missing');
    assert.equal(missingApi.status, 404);
    assert.deepEqual(await missingApi.json(), { error: 'Not found' });
    const route = await fetch(origin + '/game/arena');
    assert.equal(route.status, 200);
    assert.match(await route.text(), /PalmStrike test entry/);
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
    rmSync(staticRoot, { recursive: true, force: true });
  }
});
