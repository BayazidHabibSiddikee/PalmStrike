import assert from 'node:assert/strict';
import test from 'node:test';

test('initial joins time out without retrying or accepting late room state', async () => {
  const globals = globalThis as any;
  const previous = { WebSocket: globals.WebSocket, window: globals.window };
  const sockets: FakeSocket[] = [];
  const timers = new Map<number, () => void>();
  let timerId = 0;
  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    closed = false;
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    onclose?: (event: { code: number }) => void;
    constructor() { sockets.push(this); }
    send() {}
    close() { this.closed = true; this.readyState = 3; }
    receive(value: object) { this.onmessage?.({ data: JSON.stringify(value) }); }
  }
  globals.WebSocket = FakeSocket;
  globals.window = {
    setTimeout: (fn: () => void) => { const id = ++timerId; timers.set(id, fn); return id; },
    clearTimeout: (id: number) => timers.delete(id),
    setInterval: () => ++timerId,
    clearInterval: () => {},
  };
  try {
    const { AuthoritativeRoomClient } = await import('../src/authoritativeClient.ts');
    const client = new AuthoritativeRoomClient(() => {});
    const options = { action: 'create', mode: '1v1', gamePack: 'hand_combat', name: 'Player', styleId: 'boxing' } as const;
    client.connectAndJoin(options);
    const first = sockets[0]!;
    first.receive({ type: 'room_state', phase: 'fighting', roomCode: 'ABC123' });
    assert.equal(client.getSnapshot().status, 'connecting');
    const timeout = [...timers.values()][0]!;
    timeout();
    assert.equal(first.closed, true);
    assert.equal(client.getSnapshot().status, 'error');
    assert.match(client.getSnapshot().error, /timed out/);
    first.receive({ type: 'joined', selfId: 'p1', roomCode: 'ABC123' });
    first.receive({ type: 'room_state', phase: 'fighting' });
    assert.equal(client.getSnapshot().status, 'error');
    assert.equal(sockets.length, 1);
    client.connectAndJoin(options);
    const second = sockets[1]!;
    second.receive({ type: 'joined', selfId: 'p1', roomCode: 'DEF123', resumeToken: 'a'.repeat(64) });
    assert.equal(client.getSnapshot().status, 'connected');
    assert.equal(timers.size, 0);
    client.disconnect();
  } finally {
    globals.WebSocket = previous.WebSocket;
    globals.window = previous.window;
  }
});

test('a rejected initial join keeps the server error and closes its socket', async () => {
  const globals = globalThis as any;
  const previous = { WebSocket: globals.WebSocket, window: globals.window };
  let socket: FakeSocket | undefined;
  class FakeSocket {
    closed = false;
    onmessage?: (event: { data: string }) => void;
    constructor() { socket = this; }
    close() { this.closed = true; }
  }
  globals.WebSocket = FakeSocket;
  globals.window = { setTimeout, clearTimeout, setInterval, clearInterval };
  try {
    const { AuthoritativeRoomClient } = await import('../src/authoritativeClient.ts');
    const client = new AuthoritativeRoomClient(() => {});
    client.connectAndJoin({ action: 'join', roomCode: 'BAD', mode: '1v1', gamePack: 'hand_combat', name: 'Player', styleId: 'boxing' });
    socket!.onmessage?.({ data: JSON.stringify({ type: 'error', message: 'Room not found.' }) });
    assert.equal(socket!.closed, true);
    assert.equal(client.getSnapshot().error, 'Room not found.');
    client.disconnect();
  } finally {
    globals.WebSocket = previous.WebSocket;
    globals.window = previous.window;
  }
});
