import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomVoiceChat, microphoneFailureMessage } from '../src/voiceChat.ts';

const fighter = { roomCode: 'ROOM', selfId: 'a', voiceToken: 'test' };

function microphone() {
  const track = Object.assign(new EventTarget(), {
    stopped: false, stop() { this.stopped = true; },
  });
  return { track, stream: { getTracks: () => [track], getAudioTracks: () => [track] } };
}

function capture(getUserMedia: (constraints: MediaStreamConstraints) => Promise<unknown>) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia } } });
  return () => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  };
}

test('leaving before a permission grant stops late microphone tracks without publishing', async t => {
  const mic = microphone();
  let allow!: (stream: unknown) => void;
  t.after(capture(() => new Promise(resolve => { allow = resolve; })));
  const requests: string[] = [];
  const chat = new RoomVoiceChat(async action => { requests.push(action); return {}; }, () => {});
  const pending = chat.join(fighter);
  assert.equal(chat.getState().status, 'connecting');
  await chat.leave();
  allow(mic.stream);
  await pending;
  assert.equal(mic.track.stopped, true);
  assert.equal(chat.getState().status, 'off');
  assert.deepEqual(requests, []);
});

test('voice requests the selected microphone without opening a camera', async t => {
  let requested: MediaStreamConstraints | undefined;
  t.after(capture(async constraints => {
    requested = constraints;
    throw new DOMException('unavailable', 'OverconstrainedError');
  }));
  const chat = new RoomVoiceChat(async () => assert.fail('unexpected request'), () => {});
  await assert.rejects(chat.join(fighter, 'mic-123'));
  assert.deepEqual(requested, { audio: { echoCancellation: true, noiseSuppression: true,
    autoGainControl: true, deviceId: { exact: 'mic-123' } }, video: false });
  assert.match(chat.getState().message, /Choose another microphone in Settings/);
});

test('a canceled join is cleaned up before a replacement can publish', async t => {
  const first = microphone();
  const second = microphone();
  const streams = [first.stream, second.stream];
  t.after(capture(async () => streams.shift()));
  const joins: Array<(value: Record<string, unknown>) => void> = [];
  const requests: Array<{ action: string; room?: string }> = [];
  const chat = new RoomVoiceChat(async (action, _payload, identity) => {
    requests.push({ action, room: identity?.roomCode });
    if (action === 'join') return new Promise(resolve => joins.push(resolve));
    return {};
  }, () => {});
  const flush = () => new Promise<void>(resolve => setImmediate(resolve));
  const a = chat.join(fighter);
  await flush();
  const leaving = chat.leave();
  assert.ok(first.track.stopped);
  const b = chat.join({ ...fighter, roomCode: 'NEXT' });
  await flush();
  assert.equal(second.track.stopped, false);
  assert.deepEqual(requests, [{ action: 'join', room: 'ROOM' }]);
  joins[0]({});
  await a;
  await leaving;
  await flush();
  assert.deepEqual(requests, [
    { action: 'join', room: 'ROOM' },
    { action: 'leave', room: 'ROOM' },
    { action: 'join', room: 'NEXT' },
  ]);
  second.track.dispatchEvent(new Event('ended'));
  joins[1]({});
  await b;
  await chat.leave();
  assert.ok(second.track.stopped);
  assert.deepEqual(requests.at(-1), { action: 'leave', room: 'NEXT' });
});

test('denied microphone permission reports the error without contacting the room', async t => {
  t.after(capture(async () => { throw new Error('Permission denied'); }));
  const chat = new RoomVoiceChat(async () => assert.fail('unexpected request'), () => {});
  await assert.rejects(chat.join(fighter), /Permission denied/);
  assert.equal(chat.getState().status, 'error');
  await chat.leave();
  assert.equal(chat.getState().status, 'off');
});

test('microphone browser errors give specific recovery instructions', async t => {
  t.after(capture(async () => { throw new DOMException('denied', 'NotAllowedError'); }));
  const chat = new RoomVoiceChat(async () => assert.fail('unexpected request'), () => {});
  await assert.rejects(chat.join(fighter));
  assert.match(chat.getState().message, /Allow microphone access/);
  assert.match(microphoneFailureMessage(new DOMException('', 'NotFoundError')), /Connect a microphone/);
  assert.match(microphoneFailureMessage(new DOMException('', 'NotReadableError')), /another application/);
});
