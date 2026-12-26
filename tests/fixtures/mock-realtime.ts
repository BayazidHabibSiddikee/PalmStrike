// Only loaded by the Node voice integration test process.
const originalFetch = globalThis.fetch;
let nextSession = 0;
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (!url.startsWith('https://rtc.live.cloudflare.com/v1/apps/test-app/')) return originalFetch(input, init);
  if (new Headers(init?.headers).get('authorization') !== 'Bearer test-secret') {
    return Response.json({ errorCode: 'unauthorized' }, { status: 403 });
  }
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.endsWith('/sessions/new')) return Response.json({ sessionId: 'mock-' + ++nextSession });
  if (url.endsWith('/tracks/new') && body.sessionDescription) {
    return Response.json({ sessionDescription: { type: 'answer', sdp: 'answer' }, tracks: [{ mid: body.tracks[0].mid }] });
  }
  if (url.endsWith('/tracks/new')) {
    return Response.json({ requiresImmediateRenegotiation: true, sessionDescription: { type: 'offer', sdp: 'offer' },
      tracks: body.tracks.map((_: unknown, i: number) => ({ mid: String(i + 1) })) });
  }
  return Response.json({ ok: true });
};
