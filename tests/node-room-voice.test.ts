import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoomVoiceService, voiceConfiguration, voiceIceServers, type VoiceMember } from '../server/roomVoice.ts';

const member = (id: string, spectator = false): VoiceMember => ({
  id, name: id, spectator, voiceToken: 'secret-' + id,
});

function fixture() {
  const calls: Array<{ path: string; method: string; body?: Record<string, any> }> = [];
  let sequence = 0;
  const service = new RoomVoiceService(async (path, method, body) => {
    calls.push({ path, method, body });
    if (path === '/sessions/new') return { sessionId: 'session-' + ++sequence };
    if (path.endsWith('/tracks/new') && body?.sessionDescription) {
      return { sessionDescription: { type: 'answer', sdp: 'answer' }, tracks: [{ mid: body.tracks[0].mid }] };
    }
    if (path.endsWith('/tracks/new')) {
      return { requiresImmediateRenegotiation: true, sessionDescription: { type: 'offer', sdp: 'offer' },
        tracks: body!.tracks.map((_: unknown, i: number) => ({ mid: String(i + 1) })) };
    }
    return { ok: true };
  }, async () => ({ iceServers: [{ urls: 'stun:example.test' }] }));
  const a = member('a'), b = member('b'), outsider = member('outsider'), spectator = member('viewer', true);
  const members = () => [a, b, spectator];
  const handle = (who: VoiceMember, action: string, body = {}) =>
    service.handle(who, action, body, () => true, members);
  return { service, calls, a, b, outsider, spectator, handle };
}

test('Node voice configuration advertises only configured services', async () => {
  assert.deepEqual(voiceConfiguration({}), { sfuConfigured: false, turnConfigured: false });
  assert.deepEqual(voiceConfiguration({ REALTIME_SFU_APP_ID: 'a', REALTIME_SFU_BEARER_TOKEN: 'b' }),
    { sfuConfigured: true, turnConfigured: false });
  assert.equal((await voiceIceServers({})).relayAvailable, false);
});

test('room voice publishes and subscribes only to authorized room members', async () => {
  const { service, calls, a, b, outsider, spectator, handle } = fixture();
  assert.equal((await handle(spectator, 'join')).status, 403);
  assert.equal((await handle(a, 'publish')).status, 409);
  const [first, duplicate] = await Promise.all([handle(a, 'join'), handle(a, 'join')]);
  assert.deepEqual(first, duplicate);
  assert.equal(calls.filter(c => c.path === '/sessions/new').length, 2);
  await handle(b, 'join');
  const other = await handle(outsider, 'join');
  const publish = { mid: '0', sessionDescription: { type: 'offer', sdp: 'offer' } };
  assert.equal((await handle(a, 'publish', {})).status, 400);
  assert.equal((await handle(b, 'publish', publish)).status, 200);
  assert.equal((await handle(outsider, 'publish', publish)).status, 200);
  const participants = (await handle(a, 'participants')).data.participants;
  assert.deepEqual(participants.map((p: any) => p.playerId), ['b']);
  const sub = await handle(a, 'subscribe', { publishers: [
    ...participants, { playerId: 'outsider', publisherSessionId: other.data.publisherSessionId },
    ...participants,
  ] });
  assert.equal(sub.data.tracks.length, 1);
  assert.equal(sub.data.tracks[0].playerId, 'b');
  assert.equal((await handle(a, 'subscribe', { publishers: participants })).status, 409);
  assert.equal((await handle(a, 'renegotiate', { sessionDescription: { type: 'answer', sdp: 'answer' } })).status, 200);
  assert.equal((await handle(a, 'unsubscribe', { publisherIds: ['b'] })).data.removed, 1);
  assert.equal((await handle(a, 'unsubscribe', { publisherIds: ['b'] })).data.removed, 0);
  service.release(b);
  assert.deepEqual((await handle(a, 'participants')).data.participants, []);
  assert.ok(calls.some(c => c.path.endsWith('/tracks/close') && c.method === 'PUT'));
});

test('disconnect during session creation cannot retain a voice session', async () => {
  let finish!: (value: Record<string, unknown>) => void;
  const service = new RoomVoiceService(() => new Promise(resolve => { finish = resolve; }), async () => ({}));
  const a = member('a');
  const pending = service.handle(a, 'join', {}, () => true, () => [a]);
  await Promise.resolve();
  service.release(a);
  finish({ sessionId: 'late' });
  assert.equal((await pending).status, 503);
  assert.equal((await service.handle(a, 'participants', {}, () => true, () => [a])).status, 409);
});

test('disconnect during publication closes the late track and rejects the result', async () => {
  let finish!: (value: Record<string, unknown>) => void;
  let session = 0;
  const calls: Array<{ path: string; body?: Record<string, unknown> }> = [];
  const service = new RoomVoiceService(async (path, _method, body) => {
    calls.push({ path, body });
    if (path === '/sessions/new') return { sessionId: 's' + ++session };
    if (path.endsWith('/tracks/new')) return new Promise(resolve => { finish = resolve; });
    return { ok: true };
  }, async () => ({}));
  const a = member('a');
  await service.handle(a, 'join', {}, () => true, () => [a]);
  const publishing = service.handle(a, 'publish', { mid: '0', sessionDescription: { type: 'offer', sdp: 'offer' } },
    () => true, () => [a]);
  await Promise.resolve();
  service.release(a);
  finish({ sessionDescription: { type: 'answer', sdp: 'answer' }, tracks: [{ mid: '0' }] });
  assert.equal((await publishing).status, 403);
  assert.deepEqual(calls.at(-1), { path: '/sessions/s1/tracks/close', body: { force: true, tracks: [{ mid: '0' }] } });
});
