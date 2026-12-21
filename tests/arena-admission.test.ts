import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../cloudflare/worker.js', import.meta.url), 'utf8')
  .replace('import { DurableObject } from "cloudflare:workers";', 'class DurableObject {}');
const worker = (await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))).default;

function setup(connect = true, create = true) {
  const calls: string[] = [];
  const limiter = (name: string, success: boolean) => ({
    async limit({ key }: { key: string }) {
      calls.push(name + ':' + key);
      return { success };
    },
  });
  const env = {
    ARENA_CONNECTIONS: limiter('connect', connect),
    ARENA_CREATES: limiter('create', create),
    ROOMS: {
      getByName(code: string) {
        calls.push('room:' + code);
        return { fetch: () => Response.json({ rooms: [] }) };
      },
    },
  };
  const run = (action: string, bindings: object = env, address = '192.0.2.1') =>
    worker.fetch(new Request('https://example.org/ws/arena?action=' + action, {
      headers: { Upgrade: 'websocket', 'CF-Connecting-IP': address, 'X-Forwarded-For': '192.0.2.9' },
    }), bindings);
  return { calls, env, run };
}

test('connection denial short circuits creation and room lookup', async () => {
  const { run, calls } = setup(false);
  const response = await run('create');
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '60');
  assert.deepEqual(calls, ['connect:192.0.2.1']);
});

test('create denial leaves joins available and uses the same connection key', async () => {
  const { run, calls } = setup(true, false);
  assert.equal((await run('create')).status, 429);
  assert.equal((await run('join&room=abc123')).status, 200);
  assert.deepEqual(calls, ['connect:192.0.2.1', 'create:192.0.2.1', 'connect:192.0.2.1', 'room:ABC123']);
});

test('invalid requests skip quotas and valid creates allocate a room', async () => {
  const { run, calls } = setup();
  for (const action of ['other', 'join&room=a']) assert.equal((await run(action)).status, 400);
  assert.deepEqual(calls, []);
  assert.equal((await run('create')).status, 200);
  assert.match(calls[2], /^room:[A-Z0-9]{6}$/);
});

test('binding failures return 503 before room lookup', async () => {
  const { run, env, calls } = setup();
  env.ARENA_CONNECTIONS.limit = async () => { throw new Error('offline'); };
  assert.equal((await run('join&room=ABC123')).status, 503);
  assert.deepEqual(calls, []);
});

test('fallback separates addresses, counts both actions and resets next minute', async () => {
  const { run, env } = setup();
  const local = { ROOMS: env.ROOMS };
  const original = Date.now;
  try {
    Date.now = () => 60000;
    for (let i = 0; i < 12; i++) assert.equal((await run('create', local)).status, 200);
    assert.equal((await run('create', local)).status, 429);
    assert.equal((await run('create', local, '192.0.2.2')).status, 200);
    for (let i = 13; i < 60; i++) assert.equal((await run('join&room=ABC123', local)).status, 200);
    assert.equal((await run('join&room=ABC123', local)).status, 429);
    Date.now = () => 120000;
    assert.equal((await run('create', local)).status, 200);
  } finally {
    Date.now = original;
  }
});

test('health distinguishes bound and fallback modes without charging quota', async () => {
  const { env, calls } = setup();
  for (const [bindings, mode] of [[env, 'bindings'], [{ ROOMS: env.ROOMS }, 'isolate']]) {
    const response = await worker.fetch(new Request('https://example.org/api/health'), bindings);
    assert.equal((await response.json()).arenaRateLimits, mode);
  }
  assert.deepEqual(calls, ['room:__directory__', 'room:__directory__']);
});
