import assert from 'node:assert/strict';
import { test } from 'node:test';

test('client retries an interrupted match with its private token and stops after leaving', async () => {
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    static OPEN = 1;
    readyState = 1;
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    onerror?: () => void;
    onclose?: (event: { code: number }) => void;
    constructor(public url: string, public protocols?: string[]) { sockets.push(this); }
    send() {}
    close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
    receive(message: object) { this.onmessage?.({ data: JSON.stringify(message) }); }
  }
  const globals = globalThis as any;
  const oldSocket = globals.WebSocket;
  const oldWindow = globals.window;
  globals.WebSocket = FakeSocket;
  globals.window = { setTimeout, clearTimeout, setInterval, clearInterval };
  try {
    const { AuthoritativeRoomClient } = await import('../src/authoritativeClient.ts');
    const statuses: string[] = [];
    const client = new AuthoritativeRoomClient(snapshot => statuses.push(snapshot.status));
    client.connectAndJoin({ action: 'create', mode: '1v1', gamePack: 'hand_combat', name: 'Player', styleId: 'boxing' });
    const first = sockets[0]!;
    first.onopen?.();
    first.receive({ type: 'joined', selfId: 'p1', roomCode: 'ABC123', team: 'red', resumeToken: 'a'.repeat(64) });
    first.receive({ type: 'room_state', roomCode: 'ABC123', phase: 'fighting', fighters: [] });
    first.onerror?.();
    first.onclose?.({ code: 1006 });
    assert.equal(client.getSnapshot().status, 'reconnecting');
    await new Promise(resolve => setTimeout(resolve, 500));
    const second = sockets[1]!;
    assert.deepEqual(second.protocols, ['ps-resume.' + 'a'.repeat(64)]);
    assert.match(second.url, /room=ABC123/);
    second.onopen?.();
    second.receive({ type: 'joined', selfId: 'p1', roomCode: 'ABC123', team: 'red', resumeToken: 'b'.repeat(64) });
    assert.equal(client.getSnapshot().status, 'connected');
    assert.ok(statuses.includes('reconnecting'));
    client.disconnect();
    await new Promise(resolve => setTimeout(resolve, 500));
    assert.equal(sockets.length, 2);
    assert.equal(client.getSnapshot().status, 'idle');
  } finally {
    globals.WebSocket = oldSocket;
    globals.window = oldWindow;
  }
});
