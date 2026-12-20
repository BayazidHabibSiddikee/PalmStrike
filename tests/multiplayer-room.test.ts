import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { after, test } from 'node:test';
import WebSocket from 'ws';

const sockets: WebSocket[] = [];
let serverProcess: ChildProcess | undefined;
let serverPort = 0;

async function unusedPort(): Promise<number> {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function startServer(): Promise<void> {
  serverPort = await unusedPort();
  serverProcess = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(serverPort), NODE_ENV: 'production' },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (serverProcess.exitCode !== null) throw new Error(`PalmStrike server exited (${serverProcess.exitCode}).`);
    try {
      const response = await fetch(`http://127.0.0.1:${serverPort}/api/health`);
      if (response.ok && (await response.json() as { ok?: boolean }).ok) return;
    } catch {
      // Wait for the server socket to bind.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('PalmStrike server did not become healthy.');
}

function openSocket(): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${serverPort}/ws/arena`);
  sockets.push(socket);
  return once(socket, 'open').then(() => socket);
}

function waitForRoomState(socket: WebSocket, predicate: (state: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error('Timed out waiting for the expected room state.'));
    }, 3_000);
    const onMessage = (data: WebSocket.RawData) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(data.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      if (message.type !== 'room_state' || !predicate(message)) return;
      clearTimeout(timer);
      socket.off('message', onMessage);
      resolve(message);
    };
    socket.on('message', onMessage);
  });
}

after(() => {
  for (const socket of sockets) socket.terminate();
  if (serverProcess && serverProcess.exitCode === null) serverProcess.kill('SIGTERM');
});

test('authoritative 4v4 room admits eight players, balances teams, and starts a match', async () => {
  await startServer();
  const players = await Promise.all(Array.from({ length: 8 }, () => openSocket()));
  const hostState = waitForRoomState(players[0]!, (state) => Array.isArray(state.fighters) && state.fighters.length === 1);
  players[0]!.send(JSON.stringify({ type: 'create_room', mode: '4v4', name: 'Host' }));
  const first = await hostState;
  const roomCode = first.roomCode;
  assert.equal(first.maxPlayers, 8);
  const hostReady = waitForRoomState(players[0]!, (state) => Array.isArray(state.fighters) && state.fighters.length === 8);
  for (let index = 1; index < players.length; index++) {
    const stateWait = waitForRoomState(players[index]!, (state) => Array.isArray(state.fighters) && state.fighters.length === index + 1);
    players[index]!.send(JSON.stringify({ type: 'join_room', roomCode, name: `Fighter ${index + 1}` }));
    await stateWait;
  }

  const eightPlayerState = await hostReady;
  const fighters = eightPlayerState.fighters as Array<{ team: string }>;
  assert.equal(fighters.length, 8);
  assert.equal(fighters.filter((fighter) => fighter.team === 'red').length, 4);
  assert.equal(fighters.filter((fighter) => fighter.team === 'blue').length, 4);

  const started = waitForRoomState(players[0]!, (state) => state.phase === 'fighting');
  players[0]!.send(JSON.stringify({ type: 'start_match' }));
  const live = await started;
  assert.equal(live.roundNumber, 1);
  assert.equal((live.fighters as Array<{ hp: number }>).every((fighter) => fighter.hp === 100), true);
});
