import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomVoiceChat } from '../src/voiceChat.ts';

test('blocked remote audio can be retried without changing microphone mute', async t => {
  let allowed = false;
  const elements: Array<{ play: () => Promise<void>; pause: () => void; remove: () => void; setAttribute: () => void; srcObject: unknown }> = [];
  const originals = new Map<string, PropertyDescriptor | undefined>();
  function install(name: string, value: unknown) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  install('document', {
    createElement: () => {
      const element = {
        play: async () => { if (!allowed) throw new Error('Autoplay blocked'); },
        pause() {}, remove() {}, setAttribute() {}, srcObject: null as unknown,
      };
      elements.push(element);
      return element;
    },
    body: { appendChild() {} },
  });
  install('MediaStream', class { constructor(public tracks: unknown[]) {} });
  t.after(() => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  const chat = new RoomVoiceChat(async () => ({}), () => {});
  const internal = chat as unknown as { closed: boolean; handleRemoteTrack: (event: unknown) => void };
  internal.closed = false;
  const receive = internal.handleRemoteTrack.bind(chat);
  const first = new EventTarget();
  const second = new EventTarget();
  receive({ transceiver: { mid: '1' }, track: first });
  receive({ transceiver: { mid: '2' }, track: second });
  const flush = () => new Promise<void>(resolve => setImmediate(resolve));
  await flush();
  assert.equal(elements.length, 2);
  assert.equal(chat.getState().playbackBlocked, true);
  const oldStream = elements[0].srcObject;
  const replacement = new EventTarget();
  receive({ transceiver: { mid: '1' }, track: replacement });
  assert.notEqual(elements[0].srcObject, oldStream);
  const replacementStream = elements[0].srcObject;
  first.dispatchEvent(new Event('ended'));
  assert.equal(elements[0].srcObject, replacementStream);
  await flush();
  assert.equal(chat.getState().playbackBlocked, true);
  allowed = true;
  chat.enablePlayback();
  await flush();
  assert.equal(chat.getState().playbackBlocked, false);
  assert.equal(chat.getState().muted, false);
});
