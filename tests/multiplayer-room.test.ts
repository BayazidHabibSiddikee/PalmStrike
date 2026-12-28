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
  if (serverProcess && serverProcess.exitCode === null && serverPort > 0) return;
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

function waitForRoomStateLong(socket: WebSocket, predicate: (state: Record<string, unknown>) => boolean, timeoutMs: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let lastState: Record<string, unknown> | undefined;
    const onMessage = (data: WebSocket.RawData) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(data.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      if (message.type !== 'room_state') return;
      lastState = message;
      if (!predicate(message)) return;
      clearTimeout(timer);
      socket.off('message', onMessage);
      resolve(message);
    };
    const timer = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error(`Timed out waiting for the expected match result. Last state: ${JSON.stringify(lastState)}`));
    }, timeoutMs);
    socket.on('message', onMessage);
  });
}

async function readyGuests(host: WebSocket, guests: WebSocket[]) {
  const ready = waitForRoomState(host, state => (state.fighters as { ready: boolean }[])
    .filter(fighter => fighter.ready).length === guests.length);
  for (const guest of guests) guest.send(JSON.stringify({ type: 'ready', ready: true }));
  await ready;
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
  assert.match(String(roomCode), /^[A-HJ-NP-Z2-9]{6}$/);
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

  const preservedCapacity = waitForRoomState(players[0]!, (state) => state.mode === '4v4' && Array.isArray(state.fighters) && state.fighters.length === 8);
  players[0]!.send(JSON.stringify({ type: 'room_config', mode: '1v1' }));
  const capacityState = await preservedCapacity;
  assert.equal(capacityState.mode, '4v4', 'a room with eight fighters cannot be changed to a two-player mode');
  const balancedAfterConfig = capacityState.fighters as Array<{ team: string }>;
  assert.equal(balancedAfterConfig.filter((fighter) => fighter.team === 'red').length, 4);
  assert.equal(balancedAfterConfig.filter((fighter) => fighter.team === 'blue').length, 4);

  // The first guest starts on blue; one manual switch must not create a 5v3 match.
  players[1]!.send(JSON.stringify({ type: 'switch_team', team: 'red' }));
  const started = waitForRoomStateLong(players[0]!, (state) => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(players[0]!, players.slice(1));
  players[0]!.send(JSON.stringify({ type: 'start_match' }));
  const live = await started;
  assert.equal(live.roundNumber, 1);
  const liveFighters = live.fighters as Array<{ team: string; hp: number }>;
  assert.equal(liveFighters.every((fighter) => fighter.hp === 100), true);
  assert.equal(liveFighters.filter((fighter) => fighter.team === 'red').length, 4);
  assert.equal(liveFighters.filter((fighter) => fighter.team === 'blue').length, 4);
  const hostId = live.hostId;
  const opposingId = liveFighters.find((fighter) => fighter.team === 'blue')?.id;
  const teammateId = liveFighters.find((fighter) => fighter.team === 'red' && fighter.id !== hostId)?.id;
  assert.ok(opposingId && teammateId);
  const hitState = waitForRoomState(players[0]!, (state) => {
    const fighters = state.fighters as Array<{ id: string; hp: number }>;
    return (fighters.find((fighter) => fighter.id === opposingId)?.hp ?? 100) < 100;
  });
  players[0]!.send(JSON.stringify({
    type: 'input', moveX: 0, moveZ: 0, action: 'right_punch', pressed: true,
    blocking: false, strongGuard: false,
  }));
  const hitStateResult = await hitState;
  const hitFighters = hitStateResult.fighters as Array<{ id: string; hp: number }>;
  assert.equal(hitFighters.find((fighter) => fighter.id === teammateId)?.hp, 100);
});

test('authoritative 1v1 applies a valid attack to server-owned health', async () => {
  await startServer();
  const [host, guest] = await Promise.all([openSocket(), openSocket()]);
  const created = waitForRoomState(host, (state) => Array.isArray(state.fighters) && state.fighters.length === 1);
  host.send(JSON.stringify({ type: 'create_room', mode: '1v1', name: 'Duel Host' }));
  const lobby = await created;
  const roomCode = lobby.roomCode;
  const joined = waitForRoomState(host, (state) => Array.isArray(state.fighters) && state.fighters.length === 2);
  const guestJoined = waitForRoomState(guest, (state) => state.phase === 'lobby' && Array.isArray(state.fighters) && state.fighters.length === 2);
  guest.send(JSON.stringify({ type: 'join_room', roomCode, name: 'Duel Guest' }));
  await Promise.all([joined, guestJoined]);

  // Team switching is only valid in 4v4; a forged packet cannot break 1v1 sides.
  host.send(JSON.stringify({ type: 'switch_team', team: 'blue' }));

  const initial = waitForRoomState(host, (state) => state.phase === 'fighting' && state.countdown === 3);
  const live = waitForRoomStateLong(host, (state) => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(host, [guest]);
  host.send(JSON.stringify({ type: 'start_match' }));
  const readyState = await initial;
  assert.equal(readyState.roundTimer, 99);
  host.send(JSON.stringify({ type: 'input', action: 'kick', pressed: true, moveX: 1 }));
  const started = await live;
  assert.equal(started.roundTimer, 99);
  assert.deepEqual((started.fighters as Array<{hp:number;stamina:number;x:number;z:number}>).map(f=>[f.hp,f.stamina,f.x,f.z]),(readyState.fighters as Array<{hp:number;stamina:number;x:number;z:number}>).map(f=>[f.hp,f.stamina,f.x,f.z]));
  const fighters = started.fighters as Array<{ id: string; hp: number }>;
  assert.equal((started.fighters as Array<{ id: string; team: string }>).find((fighter) => fighter.id === started.hostId)?.team, 'red');
  const attacker = fighters.find((fighter) => fighter.id === started.hostId);
  assert.ok(attacker);
  assert.equal(attacker.hp, 100);

  const hit = waitForRoomState(host, (state) => {
    const current = state.fighters as Array<{ id: string; hp: number }>;
    return current.some((fighter) => fighter.id !== started.hostId && fighter.hp < 100);
  });
  host.send(JSON.stringify({
    type: 'input', moveX: 0, moveZ: 0, action: 'right_punch', pressed: true,
    blocking: false, strongGuard: false,
  }));
  const afterHit = await hit;
  const rival = (afterHit.fighters as Array<{ id: string; hp: number }>).find((fighter) => fighter.id !== started.hostId);
  assert.ok(rival && rival.hp < 100, 'the server should apply damage after resolving the attack');
  assert.equal((afterHit.events as Array<{ kind: string }>).some((event) => event.kind === 'hit'), true);
});

test('authoritative 1v1 accepts kick intent and validates its stamina and damage on the server', async () => {
  await startServer();
  const [host, guest] = await Promise.all([openSocket(), openSocket()]);
  const created = waitForRoomState(host, state => Array.isArray(state.fighters) && state.fighters.length === 1);
  host.send(JSON.stringify({ type: 'create_room', mode: '1v1', name: 'Kick Host' }));
  const lobby = await created;
  const joined = waitForRoomState(host, state => Array.isArray(state.fighters) && state.fighters.length === 2);
  const guestJoined = waitForRoomState(guest, state => state.phase === 'lobby' && Array.isArray(state.fighters) && state.fighters.length === 2);
  guest.send(JSON.stringify({ type: 'join_room', roomCode: lobby.roomCode, name: 'Kick Guest' }));
  await Promise.all([joined, guestJoined]);
  const live = waitForRoomStateLong(host, state => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(host, [guest]);
  host.send(JSON.stringify({ type: 'start_match' }));
  const started = await live;
  const hostId = started.hostId;
  const hit = waitForRoomState(host, state => {
    const fighters = state.fighters as Array<{ id: string; hp: number; stamina: number }>;
    return (fighters.find(fighter => fighter.id !== hostId)?.hp ?? 100) < 100;
  });
  host.send(JSON.stringify({ type: 'input', action: 'kick', pressed: true, moveX: 0, moveZ: 0,
    blocking: false, strongGuard: false, damage: 99999 }));
  const after = await hit;
  const fighters = after.fighters as Array<{ id: string; hp: number; stamina: number }>;
  assert.equal(fighters.find(fighter => fighter.id === hostId)?.stamina, 84);
  assert.equal(fighters.find(fighter => fighter.id !== hostId)?.hp, 86);
});

test('server validates sword selection and applies weapon stats to online combat', async () => {
  await startServer();
  const [host, guest] = await Promise.all([openSocket(), openSocket()]);
  const created = waitForRoomState(host, (state) => Array.isArray(state.fighters) && state.fighters.length === 1);
  host.send(JSON.stringify({ type: 'create_room', mode: '1v1', gamePack: 'sword_duel', name: 'Sword Host' }));
  const lobby = await created;
  const roomCode = lobby.roomCode;
  const joinedHost = waitForRoomState(host, (state) => Array.isArray(state.fighters) && state.fighters.length === 2);
  const joinedGuest = waitForRoomState(guest, (state) => state.phase === 'lobby' && Array.isArray(state.fighters) && state.fighters.length === 2);
  guest.send(JSON.stringify({ type: 'join_room', roomCode, name: 'Sword Guest' }));
  await Promise.all([joinedHost, joinedGuest]);

  const selected = waitForRoomState(host, (state) => {
    const fighters = state.fighters as Array<{ id: string; weaponId?: string }>;
    return fighters.find((fighter) => fighter.id === state.hostId)?.weaponId === 'soulsucker_sword';
  });
  host.send(JSON.stringify({ type: 'select_weapon', weaponId: 'soulsucker_sword' }));
  const selectedState = await selected;
  const invalidSelectionCheck = waitForRoomState(host, (state) => {
    const fighters = state.fighters as Array<{ id: string; weaponId?: string }>;
    return fighters.find((fighter) => fighter.id === state.hostId)?.weaponId === 'soulsucker_sword';
  });
  host.send(JSON.stringify({ type: 'select_weapon', weaponId: 'not_a_weapon' }));
  host.send(JSON.stringify({ type: 'room_config', mode: '1v1', gamePack: 'sword_duel' }));
  const invalidSelectionState = await invalidSelectionCheck;
  assert.equal((invalidSelectionState.fighters as Array<{ id: string; weaponId?: string }>).find((fighter) => fighter.id === invalidSelectionState.hostId)?.weaponId, 'soulsucker_sword');
  const rebalanced = invalidSelectionState.fighters as Array<{ team: string }>;
  assert.equal(rebalanced.filter((fighter) => fighter.team === 'red').length, 1);
  assert.equal(rebalanced.filter((fighter) => fighter.team === 'blue').length, 1);
  assert.equal((selectedState.fighters as Array<{ id: string; weaponId?: string }>).find((fighter) => fighter.id !== selectedState.hostId)?.weaponId, 'chevalier_sword');

  const startedWait = waitForRoomStateLong(host, (state) => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(host, [guest]);
  host.send(JSON.stringify({ type: 'start_match' }));
  const started = await startedWait;
  host.send(JSON.stringify({ type: 'select_weapon', weaponId: 'chevalier_sword' }));
  const hit = waitForRoomState(host, (state) => {
    const rival = (state.fighters as Array<{ id: string; hp: number }>).find((fighter) => fighter.id !== started.hostId);
    return rival?.hp === 86;
  });
  host.send(JSON.stringify({
    type: 'input', moveX: 0, moveZ: 0, action: 'right_punch', pressed: true,
    blocking: false, strongGuard: false,
  }));
  const afterHit = await hit;
  const fighters = afterHit.fighters as Array<{ id: string; hp: number; weaponId?: string }>;
  assert.equal(fighters.find((fighter) => fighter.id === started.hostId)?.weaponId, 'soulsucker_sword');
  assert.equal(fighters.find((fighter) => fighter.id !== started.hostId)?.hp, 86);
});

test('team battle damage ignores teammates and still hits an opposing fighter', async () => {
  await startServer();
  const players = await Promise.all(Array.from({ length: 4 }, () => openSocket()));
  const created = waitForRoomState(players[0]!, (state) => Array.isArray(state.fighters) && state.fighters.length === 1);
  players[0]!.send(JSON.stringify({ type: 'create_room', mode: '4v4', name: 'Red One' }));
  const lobby = await created;
  const roomCode = lobby.roomCode;
  for (let index = 1; index < players.length; index++) {
    const joined = waitForRoomState(players[0]!, (state) => Array.isArray(state.fighters) && state.fighters.length === index + 1);
    const peerState = waitForRoomState(players[index]!, (state) => state.phase === 'lobby' && Array.isArray(state.fighters) && state.fighters.length === index + 1);
    players[index]!.send(JSON.stringify({ type: 'join_room', roomCode, name: `Team Fighter ${index + 1}` }));
    await Promise.all([joined, peerState]);
  }
  const startedWait = waitForRoomStateLong(players[0]!, (state) => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(players[0]!, players.slice(1));
  players[0]!.send(JSON.stringify({ type: 'start_match' }));
  const started = await startedWait;
  const startFighters = started.fighters as Array<{ id: string; team: string; hp: number }>;
  const teammate = startFighters.find((fighter) => fighter.team === 'red' && fighter.id !== started.hostId);
  const enemy = startFighters.find((fighter) => fighter.team === 'blue');
  assert.ok(teammate && enemy);

  const result = waitForRoomState(players[0]!, (state) => {
    const fighters = state.fighters as Array<{ id: string; hp: number }>;
    const ally = fighters.find((fighter) => fighter.id === teammate.id);
    const rival = fighters.find((fighter) => fighter.id === enemy.id);
    return ally?.hp === 100 && (rival?.hp ?? 100) < 100;
  });
  players[0]!.send(JSON.stringify({
    type: 'input', moveX: 0, moveZ: 0, action: 'right_punch', pressed: true,
    blocking: false, strongGuard: false,
  }));
  const afterHit = await result;
  const fighters = afterHit.fighters as Array<{ id: string; hp: number }>;
  assert.equal(fighters.find((fighter) => fighter.id === teammate.id)?.hp, 100);
  assert.ok((fighters.find((fighter) => fighter.id === enemy.id)?.hp ?? 100) < 100);
});

test('4v4 awards team points for a knockout and respawns the defeated fighter', async (t) => {
  await startServer();
  const players = await Promise.all(Array.from({ length: 8 }, () => openSocket()));
  const created = waitForRoomState(players[0]!, (state) => Array.isArray(state.fighters) && state.fighters.length === 1);
  players[0]!.send(JSON.stringify({ type: 'create_room', mode: '4v4', name: 'Red Striker' }));
  const lobby = await created;
  for (let index = 1; index < players.length; index++) {
    const hostState = waitForRoomState(players[0]!, (state) => Array.isArray(state.fighters) && state.fighters.length === index + 1);
    const guestState = waitForRoomState(players[index]!, (state) => state.phase === 'lobby' && Array.isArray(state.fighters) && state.fighters.length === index + 1);
    players[index]!.send(JSON.stringify({ type: 'join_room', roomCode: lobby.roomCode, name: `Battle Fighter ${index + 1}` }));
    await Promise.all([hostState, guestState]);
  }

  const startedWait = waitForRoomState(players[0]!, (state) => state.phase === 'fighting');
  await readyGuests(players[0]!, players.slice(1));
  players[0]!.send(JSON.stringify({ type: 'start_match' }));
  let current = await startedWait;
  const hostId = String(current.hostId);
  const firstTarget = (current.fighters as Array<{ id: string; team: string; hp: number }>)
    .find((fighter) => fighter.team === 'blue');
  assert.ok(firstTarget);
  const targetSocket = players[(current.fighters as Array<{ id: string }>).findIndex((fighter) => fighter.id === firstTarget.id)];
  assert.ok(targetSocket);
  const advance = () => targetSocket.send(JSON.stringify({
    type: 'input', moveX: 0, moveZ: 1, action: 'none', pressed: false,
    blocking: false, strongGuard: false,
  }));
  advance();
  // The live clients renew their held movement every 50 ms. Simulate that,
  // rather than relying on a single packet to move indefinitely.
  const advanceTimer = setInterval(advance, 100);
  t.after(() => clearInterval(advanceTimer));

  let targetHp = firstTarget.hp;
  for (let strike = 0; strike < 9; strike++) {
    const attacker = (current.fighters as Array<{ id: string; move: string }>).find((fighter) => fighter.id === hostId);
    if (attacker?.move !== 'none') {
      current = await waitForRoomState(players[0]!, (state) =>
        (state.fighters as Array<{ id: string; move: string }>).find((fighter) => fighter.id === hostId)?.move === 'none',
      );
    }
    const before = targetHp;
    const hit = waitForRoomStateLong(players[0]!, (state) => {
      const target = (state.fighters as Array<{ id: string; hp: number; ko: boolean }>).find((fighter) => fighter.id === firstTarget.id);
      return !!target && (target.hp < before || target.ko);
    }, 2_500);
    players[0]!.send(JSON.stringify({
      type: 'input', moveX: 0, moveZ: 0, action: 'heavy_strike', pressed: true,
      blocking: false, strongGuard: false,
    }));
    current = await hit;
    const target = (current.fighters as Array<{ id: string; hp: number; ko: boolean }>).find((fighter) => fighter.id === firstTarget.id)!;
    targetHp = target.hp;
    if (target.ko) break;
  }

  clearInterval(advanceTimer);
  const knockedOut = (current.fighters as Array<{ id: string; hp: number; ko: boolean; deaths: number }>).find((fighter) => fighter.id === firstTarget.id);
  const striker = (current.fighters as Array<{ id: string; kills: number }>).find((fighter) => fighter.id === hostId);
  assert.ok(knockedOut?.ko && knockedOut.deaths === 1, 'the opposing fighter should be knocked out once');
  assert.equal(current.redScore, 1);
  assert.equal(striker?.kills, 1);

  const respawned = await waitForRoomStateLong(players[0]!, (state) => {
    const target = (state.fighters as Array<{ id: string; hp: number; ko: boolean }>).find((fighter) => fighter.id === firstTarget.id);
    return !!target && !target.ko && target.hp === 100;
  }, 4_000);
  assert.equal((respawned.fighters as Array<{ id: string; hp: number; ko: boolean }>).find((fighter) => fighter.id === firstTarget.id)?.ko, false);
  assert.equal(respawned.redScore, 1, 'respawning should preserve the team score');
});

test('1v1 duel completes best-of-three rounds and ends after two round wins', async () => {
  await startServer();
  const [host, guest] = await Promise.all([openSocket(), openSocket()]);
  const created = waitForRoomState(host, (state) => Array.isArray(state.fighters) && state.fighters.length === 1);
  host.send(JSON.stringify({ type: 'create_room', mode: '1v1', name: 'Round Host' }));
  const lobby = await created;
  const roomCode = lobby.roomCode;
  const joined = waitForRoomState(host, (state) => Array.isArray(state.fighters) && state.fighters.length === 2);
  const guestJoined = waitForRoomState(guest, (state) => state.phase === 'lobby' && Array.isArray(state.fighters) && state.fighters.length === 2);
  guest.send(JSON.stringify({ type: 'join_room', roomCode, name: 'Round Guest' }));
  await Promise.all([joined, guestJoined]);

  const live = waitForRoomStateLong(host, (state) => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(host, [guest]);
  host.send(JSON.stringify({ type: 'start_match' }));
  const started = await live;
  const hostId = started.hostId;
  let previousScore = (started.redScore as number) + (started.blueScore as number);
  let current = started;
  for (let round = 1; round <= 2; round++) {
    for (let strike = 0; strike < 16; strike++) {
      const self = (current.fighters as Array<{ id: string; move: string }>).find((fighter) => fighter.id === hostId);
      if (self?.move !== 'none') {
        current = await waitForRoomState(host, (state) =>
          (state.fighters as Array<{ id: string; move: string }>).find((fighter) => fighter.id === hostId)?.move === 'none',
        );
      }
      const rival = (current.fighters as Array<{ id: string; hp: number }>).find((fighter) => fighter.id !== hostId);
      assert.ok(rival);
      const previousHp = rival.hp;
      const hitOrScore = waitForRoomStateLong(host, (state) => {
        const score = (state.redScore as number) + (state.blueScore as number);
        const target = (state.fighters as Array<{ id: string; hp: number }>).find((fighter) => fighter.id !== hostId);
        return state.phase === 'ended' || score > previousScore || (target?.hp ?? 100) < previousHp;
      }, 2_500);
      host.send(JSON.stringify({
        type: 'input', moveX: 0, moveZ: 1, action: 'right_punch', pressed: true,
        blocking: false, strongGuard: false,
      }));
      current = await hitOrScore;
      if (current.phase === 'ended' || (current.redScore as number) + (current.blueScore as number) > previousScore) break;
    }
    const scored = current;
    assert.ok((scored.redScore as number) + (scored.blueScore as number) > previousScore, `round ${round} should finish with a score`);
    assert.equal(scored.redScore as number, round, `red should win round ${round}`);
    if (round === 1) {
      assert.equal(scored.phase, 'fighting');
      const nextRound = await waitForRoomStateLong(host, (state) => state.roundNumber === 2 && state.phase === 'fighting', 5_000);
      current = nextRound;
      assert.equal(nextRound.redScore, 1);
    } else {
      const finished = await waitForRoomStateLong(host, (state) => state.phase === 'ended', 5_000);
      current = finished;
      assert.match(String(finished.winnerText), /PLAYER RED WINS THE DUEL/);
    }
    previousScore = (scored.redScore as number) + (scored.blueScore as number);
  }

  const firstVote = waitForRoomState(host, (state) => state.phase === 'ended' && state.rematchVotes === 1);
  host.send(JSON.stringify({ type: 'rematch' }));
  await firstVote;
  const restarted = waitForRoomState(host, (state) => state.phase === 'fighting' && state.roundNumber === 1 && state.redScore === 0 && state.blueScore === 0);
  guest.send(JSON.stringify({ type: 'rematch' }));
  const rematch = await restarted;
  assert.equal(rematch.rematchVotes, 0);
  assert.equal((rematch.fighters as Array<{ hp: number }>).every((fighter) => fighter.hp === 100), true);
});

async function browserJoin(query: string) {
  const socket = new WebSocket('ws://127.0.0.1:' + serverPort + '/ws/arena?' + query);
  sockets.push(socket);
  const state = await waitForRoomState(socket, () => true);
  return { socket, state };
}

test('browser URL handshake transfers duel hosting to a fighter and resolves a forfeit', async () => {
  await startServer();
  const host = await browserJoin('action=create&mode=1v1&name=First');
  const join = 'action=join&room=' + host.state.roomCode;
  const viewer = await browserJoin(join + '&spectate=1');
  const guest = await browserJoin(join + '&name=Rival');
  const live = waitForRoomStateLong(guest.socket, state => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(host.socket, [guest.socket]);
  host.socket.send(JSON.stringify({ type: 'start_match' }));
  await live;
  const result = waitForRoomState(guest.socket, state => state.phase === 'ended');
  host.socket.close();
  const end = await result;
  assert.equal(end.blueScore, 2);
  assert.match(String(end.winnerText), /BLUE WINS BY FORFEIT/);
  assert.equal(end.hostId, (end.fighters as { id: string }[])[0].id);
  assert.equal(end.spectatorCount, 1);
  viewer.socket.close();
  guest.socket.close();
});

test('Royale preserves free-for-all teams and ends when one fighter remains', async () => {
  await startServer();
  const host = await browserJoin('action=create&mode=royale&name=Survivor');
  const join = 'action=join&room=' + host.state.roomCode;
  const a = await browserJoin(join + '&name=Alpha');
  const b = await browserJoin(join + '&name=Bravo');
  const live = waitForRoomStateLong(host.socket, state => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(host.socket, [a.socket, b.socket]);
  host.socket.send(JSON.stringify({ type: 'start_match' }));
  const match = await live;
  assert.ok((match.fighters as { team: string }[]).every(f => f.team === 'ffa'));
  const twoLeft = waitForRoomState(host.socket, state => (state.fighters as unknown[]).length === 2);
  a.socket.close();
  assert.equal((await twoLeft).phase, 'fighting');
  const result = waitForRoomState(host.socket, state => state.phase === 'ended');
  b.socket.close();
  const final = await result;
  assert.equal(final.winnerText, 'SURVIVOR WINS ROYALE!');
  assert.equal(final.winnerId, (final.fighters as {id: string}[])[0].id);
  host.socket.close();
});

test('invalid room joins preserve membership and eight-player matches transfer hosting consistently', async () => {
  await startServer();
  const host = await browserJoin('action=create&mode=4v4&name=Original');
  const roomCode = String(host.state.roomCode);
  const peers: WebSocket[] = [];
  for (let i = 1; i < 8; i++) {
    const joined = await browserJoin('action=join&room=' + roomCode + '&name=Peer' + i);
    peers.push(joined.socket);
  }

  const error = new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => { host.socket.off('message', onMessage); reject(new Error('Missing join error')); }, 3000);
    function onMessage(data: WebSocket.RawData) {
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      if (message.type !== 'error') return;
      clearTimeout(timer);
      host.socket.off('message', onMessage);
      resolve(message);
    }
    host.socket.on('message', onMessage);
  });
  host.socket.send(JSON.stringify({ type: 'join_room', roomCode: '!!!!!!' }));
  assert.match(String((await error).message), /not found/);
  const stillMember = waitForRoomState(peers[0]!, state => (state.fighters as Array<{ ready: boolean; name: string }>)
    .some(fighter => fighter.name === 'Peer1' && fighter.ready));
  peers[0]!.send(JSON.stringify({ type: 'ready', ready: true }));
  const lobby = await stillMember;
  assert.equal((lobby.fighters as unknown[]).length, 8);
  assert.equal(lobby.hostId, host.state.hostId);

  const started = waitForRoomStateLong(host.socket, state => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(host.socket, peers);
  host.socket.send(JSON.stringify({ type: 'start_match' }));
  const live = await started;
  const successor = (live.fighters as Array<{ id: string; name: string }>).find(fighter => fighter.name === 'Peer1');
  assert.ok(successor);
  const transferred = peers.map(socket => waitForRoomState(socket, state =>
    state.phase === 'fighting' && state.hostId === successor.id && (state.fighters as unknown[]).length === 7));
  host.socket.close();
  const states = await Promise.all(transferred);
  for (const state of states) {
    assert.equal(state.roomCode, roomCode);
    assert.equal(state.hostId, successor.id);
  }

  const spectator = await browserJoin('action=join&room=' + roomCode + '&spectate=1');
  assert.equal((spectator.state.fighters as unknown[]).length, 7);
  assert.equal(spectator.state.spectatorCount, 1);
  const initial = (states[0]!.fighters as Array<{ id: string; x: number; z: number }>).find(fighter => fighter.id === successor.id)!;
  const synchronized = [...peers, spectator.socket].map(socket => waitForRoomState(socket, state => {
    const fighter = (state.fighters as Array<{ id: string; x: number; z: number }>).find(f => f.id === successor.id);
    return !!fighter && Math.hypot(fighter.x - initial.x, fighter.z - initial.z) > 0.2;
  }));
  peers[0]!.send(JSON.stringify({ type: 'input', moveX: 0, moveZ: 1, action: 'none', pressed: false, blocking: false, strongGuard: false }));
  const moved = await Promise.all(synchronized);
  for (const state of moved) assert.equal(state.hostId, successor.id);
  spectator.socket.close();
  for (const socket of peers) socket.close();
});

function waitForJoined(socket: WebSocket): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off('message', onMessage); reject(new Error('Missing joined message')); }, 3000);
    function onMessage(data: WebSocket.RawData) {
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      if (message.type !== 'joined') return;
      clearTimeout(timer);
      socket.off('message', onMessage);
      resolve(message);
    }
    socket.on('message', onMessage);
  });
}

test('interrupted fighters reclaim their authoritative identity with a rotating private token', async () => {
  await startServer();
  const host = await openSocket();
  const joinedHost = waitForJoined(host);
  host.send(JSON.stringify({ type: 'create_room', mode: '1v1', name: 'Returning' }));
  const identity = await joinedHost;
  assert.match(String(identity.resumeToken), /^[0-9a-f]{64}$/);
  const guest = await browserJoin('action=join&room=' + identity.roomCode + '&name=Opponent');
  const started = waitForRoomStateLong(guest.socket, state => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  await readyGuests(host, [guest.socket]);
  host.send(JSON.stringify({ type: 'start_match' }));
  await started;

  const moved = waitForRoomState(guest.socket, state => (state.fighters as Array<{ id: string; x: number }>)
    .some(f => f.id === identity.selfId && Math.abs(f.x) > 0.2));
  host.send(JSON.stringify({ type: 'input', moveX: 1, moveZ: 0, action: 'none', pressed: false }));
  await moved;
  const stillFighting = waitForRoomStateLong(guest.socket, state => state.phase === 'fighting' && Number(state.countdown ?? 0) === 0, 8_000);
  host.terminate();
  await stillFighting;
  const url = 'ws://127.0.0.1:' + serverPort + '/ws/arena?action=join&room=' + identity.roomCode;
  const invalid = new WebSocket(url, ['ps-resume.' + '0'.repeat(64)]);
  sockets.push(invalid);
  const [invalidCode] = await once(invalid, 'close');
  assert.equal(invalidCode, 1008);

  const returning = new WebSocket(url, ['ps-resume.' + identity.resumeToken]);
  sockets.push(returning);
  const resumed = await waitForJoined(returning);
  assert.equal(resumed.selfId, identity.selfId);
  assert.equal(resumed.team, identity.team);
  assert.notEqual(resumed.resumeToken, identity.resumeToken);
  const replay = new WebSocket(url, ['ps-resume.' + identity.resumeToken]);
  sockets.push(replay);
  assert.equal((await once(replay, 'close'))[0], 1008);
  const replaced = once(returning, 'close');
  const takeover = new WebSocket(url, ['ps-resume.' + resumed.resumeToken]);
  sockets.push(takeover);
  const replacedIdentity = await waitForJoined(takeover);
  assert.equal(replacedIdentity.selfId, identity.selfId);
  assert.equal((await replaced)[0], 4001);
  const end = waitForRoomState(guest.socket, state => state.phase === 'ended');
  takeover.close(1000);
  assert.match(String((await end).winnerText), /FORFEIT/);
  guest.socket.close();
});

test('real client rejoins an interrupted match with the same identity', { timeout: 15000 }, async () => {
  await startServer();
  const globals = globalThis as any;
  const previous = new Map(['window', 'location', 'WebSocket'].map(key =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.defineProperty(globals, 'window', { configurable: true, value: globalThis });
  Object.defineProperty(globals, 'location', { configurable: true, value: {
    hostname: '127.0.0.1', origin: 'http://127.0.0.1:' + serverPort,
  } });
  Object.defineProperty(globals, 'WebSocket', { configurable: true, value: WebSocket });
  let host: import('../src/authoritativeClient.ts').AuthoritativeRoomClient | undefined;
  let guest: import('../src/authoritativeClient.ts').AuthoritativeRoomClient | undefined;
  const waitUntil = async (predicate: () => boolean) => {
    const deadline = Date.now() + 5000;
    while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(predicate(), 'Timed out waiting for client state.');
  };
  try {
    const { AuthoritativeRoomClient } = await import('../src/authoritativeClient.ts');
    let reconnecting = false;
    host = new AuthoritativeRoomClient(snap => { if (snap.status === 'reconnecting') reconnecting = true; });
    guest = new AuthoritativeRoomClient(() => {});
    const options = { mode: '1v1', gamePack: 'hand_combat', styleId: 'boxing' } as const;
    host.connectAndJoin({ ...options, action: 'create', name: 'Host' });
    await waitUntil(() => !!host!.getSnapshot().roomCode && host!.isConnected);
    const { roomCode, selfId } = host.getSnapshot();
    guest.connectAndJoin({ ...options, action: 'join', roomCode, name: 'Guest' });
    await waitUntil(() => guest!.isConnected && host!.getSnapshot().fighters.length === 2);
    guest.setReady(true);
    await waitUntil(() => host!.getSnapshot().fighters.some(f => f.id !== selfId && f.ready));
    host.startRoomMatch();
    await waitUntil(() => host!.getSnapshot().phase === 'fighting');
    (Reflect.get(host, 'ws') as WebSocket).terminate();
    await waitUntil(() => reconnecting);
    await waitUntil(() => host!.isConnected && host!.getSnapshot().phase === 'fighting');
    assert.equal(host.getSnapshot().selfId, selfId);
    assert.equal(host.getSnapshot().roomCode, roomCode);
    assert.equal(host.getSnapshot().fighters.length, 2);
  } finally {
    host?.disconnect();
    guest?.disconnect();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globals, key, descriptor);
      else Reflect.deleteProperty(globals, key);
    }
  }
});
