/** Room-scoped Cloudflare Realtime signaling for the Node server. */
export interface VoiceMember {
  id: string;
  name: string;
  spectator: boolean;
  voiceToken: string;
}

type Payload = Record<string, any>;
type Transport = (path: string, method: string, body?: Payload) => Promise<Payload>;
interface Subscription { mid: string; playerId: string; name: string; sessionId: string }
interface Sessions {
  publisherSessionId: string;
  subscriberSessionId: string;
  published: boolean;
  publisherMid?: string;
  awaitingAnswer?: boolean;
  subscriptions: Subscription[];
}
interface VoiceState {
  generation: number;
  sessions?: Sessions;
  queue: Promise<unknown>;
  pending: number;
}

export function voiceConfiguration(env: NodeJS.ProcessEnv) {
  return {
    sfuConfigured: !!(env.REALTIME_SFU_APP_ID?.trim() && env.REALTIME_SFU_BEARER_TOKEN?.trim()),
    turnConfigured: !!(env.REALTIME_TURN_KEY_ID?.trim() && env.REALTIME_TURN_KEY_SECRET?.trim()),
  };
}

async function requestJson(url: string, secret: string, method: string, body?: Payload): Promise<Payload> {
  const response = await fetch(url, {
    method, headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => ({})) as Payload;
  if (!response.ok || data.errorCode || data.errorDescription) throw new Error('Voice service is unavailable.');
  return data;
}

export function createVoiceTransport(env: NodeJS.ProcessEnv): Transport {
  return async (path, method, body) => {
    const app = env.REALTIME_SFU_APP_ID?.trim(), secret = env.REALTIME_SFU_BEARER_TOKEN?.trim();
    if (!app || !secret) throw new Error('Voice chat is not configured on the room server.');
    return requestJson('https://rtc.live.cloudflare.com/v1/apps/' + encodeURIComponent(app) + path, secret, method, body);
  };
}

export async function voiceIceServers(env: NodeJS.ProcessEnv): Promise<Payload> {
  const id = env.REALTIME_TURN_KEY_ID?.trim(), secret = env.REALTIME_TURN_KEY_SECRET?.trim();
  if (!id || !secret) return { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], relayAvailable: false };
  const data = await requestJson('https://rtc.live.cloudflare.com/v1/turn/keys/' +
    encodeURIComponent(id) + '/credentials/generate-ice-servers', secret, 'POST', { ttl: 3600 });
  if (!Array.isArray(data.iceServers) || !data.iceServers.length) throw new Error('Voice relay credentials could not be created.');
  return { iceServers: data.iceServers, relayAvailable: true };
}

export class RoomVoiceService {
  private readonly states = new WeakMap<VoiceMember, VoiceState>();
  constructor(private readonly transport: Transport, private readonly ice: () => Promise<Payload>) {}

  private state(member: VoiceMember): VoiceState {
    let state = this.states.get(member);
    if (!state) {
      state = { generation: 0, queue: Promise.resolve(), pending: 0 };
      this.states.set(member, state);
    }
    return state;
  }

  private async closeTracks(sessionId: string, mids: string[]): Promise<void> {
    if (!sessionId || !mids.length) return;
    try {
      await this.transport('/sessions/' + encodeURIComponent(sessionId) + '/tracks/close', 'PUT',
        { force: true, tracks: mids.map(mid => ({ mid })) });
    } catch { /* The browser also closes its peer connections. */ }
  }

  private async discard(sessions: Sessions): Promise<void> {
    await Promise.allSettled([
      this.closeTracks(sessions.publisherSessionId, sessions.publisherMid ? [sessions.publisherMid] : []),
      this.closeTracks(sessions.subscriberSessionId, sessions.subscriptions.map(track => track.mid)),
    ]);
  }

  /** Revoke immediately, including any operations still waiting on the SFU. */
  release(member: VoiceMember): void {
    const state = this.states.get(member);
    if (!state) return;
    state.generation++;
    const sessions = state.sessions;
    state.sessions = undefined;
    if (sessions) void this.discard(sessions);
  }

  async handle(
    member: VoiceMember, action: string, body: Payload,
    current: () => boolean, members: () => Iterable<VoiceMember>,
  ): Promise<{ status: number; data: Payload }> {
    const state = this.state(member);
    if (state.pending >= 16) return { status: 429, data: { error: 'Too many voice requests.' } };
    const generation = state.generation;
    state.pending++;
    const operation = state.queue.then(async () => {
      const valid = () => current() && state.generation === generation;
      const reply = (status: number, data: Payload) => ({ status, data });
      if (!valid() || member.spectator) return reply(403, { error: 'Voice access is not authorized.' });
      if (action === 'leave') {
        this.release(member);
        return reply(200, { ok: true });
      }
      if (action === 'join') {
        if (!state.sessions) {
          const first = await this.transport('/sessions/new', 'POST');
          if (typeof first.sessionId !== 'string' || !first.sessionId) throw new Error('Voice session could not be created.');
          const sessions: Sessions = { publisherSessionId: first.sessionId, subscriberSessionId: '', published: false, subscriptions: [] };
          try {
            if (!valid()) throw new Error('Voice access expired.');
            const second = await this.transport('/sessions/new', 'POST');
            if (typeof second.sessionId !== 'string' || !second.sessionId) throw new Error('Voice session could not be created.');
            sessions.subscriberSessionId = second.sessionId;
            if (!valid()) throw new Error('Voice access expired.');
            state.sessions = sessions;
          } catch (error) {
            await this.discard(sessions);
            throw error;
          }
        }
        return reply(200, { ok: true, publisherSessionId: state.sessions.publisherSessionId,
          subscriberSessionId: state.sessions.subscriberSessionId });
      }
      const session = state.sessions;
      if (!session) return reply(409, { error: 'Join room voice first.' });
      if (action === 'ice-servers') {
        const config = await this.ice();
        return valid() ? reply(200, config) : reply(403, { error: 'Voice access expired.' });
      }
      if (action === 'participants') {
        const participants = Array.from(members()).filter(m => m !== member && !m.spectator && this.states.get(m)?.sessions?.published)
          .map(m => ({ playerId: m.id, name: m.name, publisherSessionId: this.states.get(m)!.sessions!.publisherSessionId }));
        return reply(200, { participants });
      }
      const sessionPath = '/sessions/' + encodeURIComponent(session.subscriberSessionId);
      if (action === 'publish') {
        const desc = body.sessionDescription;
        if (session.published) return reply(409, { error: 'Microphone is already published.' });
        if (typeof body.mid !== 'string' || !body.mid || desc?.type !== 'offer' || typeof desc.sdp !== 'string' || !desc.sdp)
          return reply(400, { error: 'A microphone offer and media ID are required.' });
        const result = await this.transport('/sessions/' + encodeURIComponent(session.publisherSessionId) + '/tracks/new', 'POST',
          { sessionDescription: desc, tracks: [{ location: 'local', mid: body.mid, trackName: 'mic' }] });
        const track = result.tracks?.[0];
        if (result.sessionDescription?.type !== 'answer' || typeof result.sessionDescription.sdp !== 'string' ||
          !track || track.errorCode || track.errorDescription) {
          if (track && !track.errorCode && !track.errorDescription) await this.closeTracks(session.publisherSessionId, [body.mid]);
          throw new Error('Voice service could not publish the microphone.');
        }
        if (!valid()) {
          await this.closeTracks(session.publisherSessionId, [body.mid]);
          return reply(403, { error: 'Voice access expired.' });
        }
        session.publisherMid = body.mid;
        session.published = true;
        return reply(200, { sessionDescription: result.sessionDescription, tracks: result.tracks });
      }
      if (action === 'subscribe') {
        if (session.awaitingAnswer) return reply(409, { error: 'Complete voice negotiation first.' });
        const available = Array.from(members()).filter(m => m !== member && !m.spectator && this.states.get(m)?.sessions?.published);
        const selected = new Map<string, { playerId: string; name: string; publisherSessionId: string }>();
        for (const item of Array.isArray(body.publishers) ? body.publishers.slice(0, 7) : []) {
          const match = available.find(m => m.id === item?.playerId &&
            this.states.get(m)?.sessions?.publisherSessionId === item?.publisherSessionId);
          if (match && !session.subscriptions.some(t => t.playerId === match.id)) {
            selected.set(match.id, { playerId: match.id, name: match.name, publisherSessionId: item.publisherSessionId });
          }
        }
        const list = [...selected.values()];
        if (!list.length) return reply(200, { tracks: [], requiresImmediateRenegotiation: false });
        const result = await this.transport(sessionPath + '/tracks/new', 'POST', {
          tracks: list.map(m => ({ location: 'remote', sessionId: m.publisherSessionId, trackName: 'mic' })),
        });
        const returned = Array.isArray(result.tracks) ? result.tracks : [];
        if (returned.length !== list.length || returned.some((track: Payload) =>
          !track || track.errorCode || track.errorDescription || typeof track.mid !== 'string')) {
          await this.closeTracks(session.subscriberSessionId, returned
            .filter((track: Payload) => track && !track.errorCode && typeof track.mid === 'string')
            .map((track: Payload) => track.mid));
          throw new Error('Incomplete voice subscription.');
        }
        const tracks: Subscription[] = returned.map((track: Payload, i: number) => {
          return { mid: track.mid, sessionId: list[i]!.publisherSessionId, playerId: list[i]!.playerId, name: list[i]!.name };
        });
        if (!valid()) {
          await this.closeTracks(session.subscriberSessionId, tracks.map(track => track.mid));
          return reply(403, { error: 'Voice access expired.' });
        }
        session.subscriptions.push(...tracks);
        session.awaitingAnswer = result.requiresImmediateRenegotiation === true;
        return reply(200, { tracks, requiresImmediateRenegotiation: result.requiresImmediateRenegotiation === true,
          sessionDescription: result.sessionDescription ?? null });
      }
      if (action === 'unsubscribe') {
        if (session.awaitingAnswer) return reply(409, { error: 'Complete voice negotiation first.' });
        const ids = new Set(Array.isArray(body.publisherIds) ? body.publisherIds.slice(0, 8) : []);
        const removing = session.subscriptions.filter(t => ids.has(t.playerId));
        if (removing.length) {
          const result = await this.transport(sessionPath + '/tracks/close', 'PUT',
            { force: true, tracks: removing.map(t => ({ mid: t.mid })) });
          if (Array.isArray(result.tracks) && result.tracks.some((t: Payload) =>
            (t.errorCode || t.errorDescription) && t.errorCode !== 'close_track_error')) throw new Error('Voice unsubscribe failed.');
          session.subscriptions = session.subscriptions.filter(t => !ids.has(t.playerId));
        }
        return reply(200, { ok: true, removed: removing.length });
      }
      if (action === 'renegotiate') {
        if (!session.awaitingAnswer) return reply(409, { error: 'No voice negotiation is pending.' });
        const desc = body.sessionDescription;
        if (desc?.type !== 'answer' || typeof desc.sdp !== 'string' || !desc.sdp)
          return reply(400, { error: 'A voice answer is required.' });
        await this.transport(sessionPath + '/renegotiate', 'PUT', { sessionDescription: desc });
        session.awaitingAnswer = false;
        return reply(200, { ok: true });
      }
      return reply(404, { error: 'Unknown voice operation.' });
    }).catch(() => ({ status: 503, data: { error: 'Voice service unavailable. Check server configuration and try again.' } }));
    state.queue = operation;
    try { return await operation; } finally { state.pending--; }
  }
}
