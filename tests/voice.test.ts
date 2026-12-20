import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomVoiceChat } from '../src/voiceChat.ts';

const fighter = { roomCode: 'ROOM', selfId: 'a', voiceToken: 'test' };

function microphone() {
  const track = Object.assign(new EventTarget(), {
    stopped: false, stop() { this.stopped = true; },
  });
  return { track, stream: { getTracks: () => [track], getAudioTracks: () => [track] } };
}

function capture(getUserMedia: () => Promise<unknown>) {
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

test('an old room response cannot publish or stop the next microphone', async t => {
  const first = microphone();
  const second = microphone();
  const streams = [first.stream, second.stream];
  t.after(capture(async () => streams.shift()));
  const joins: Array<(value: Record<string, unknown>) => void> = [];
  const requests: string[] = [];
  const chat = new RoomVoiceChat(async action => {
    requests.push(action);
    if (action === 'join') return new Promise(resolve => joins.push(resolve));
    return {};
  }, () => {});
  const a = chat.join(fighter);
  await Promise.resolve();
  await chat.leave();
  assert.ok(first.track.stopped);
  const b = chat.join({ ...fighter, roomCode: 'NEXT' });
  await Promise.resolve();
  joins[0]({});
  await a;
  assert.equal(chat.getState().status, 'connecting');
  assert.equal(second.track.stopped, false);
  second.track.dispatchEvent(new Event('ended'));
  joins[1]({});
  await b;
  assert.ok(second.track.stopped);
  assert.equal(chat.getState().status, 'error');
  assert.match(chat.getState().message, /disconnected/);
  assert.deepEqual(requests, ['join', 'leave', 'join', 'leave']);
});

test('denied microphone permission reports the error without contacting the room', async t => {
  t.after(capture(async () => { throw new Error('Permission denied'); }));
  const chat = new RoomVoiceChat(async () => assert.fail('unexpected request'), () => {});
  await assert.rejects(chat.join(fighter), /Permission denied/);
  assert.equal(chat.getState().status, 'error');
  await chat.leave();
  assert.equal(chat.getState().status, 'off');
});
