import { requestMicrophone } from './input/microphoneDevice.ts';

export type VoiceChatStatus = 'off' | 'connecting' | 'live' | 'error';

export interface VoiceChatState {
  status: VoiceChatStatus;
  joined: boolean;
  muted: boolean;
  playbackBlocked: boolean;
  participants: number;
  message: string;
}

export interface VoiceRoomIdentity {
  roomCode: string;
  selfId: string;
  voiceToken: string;
}

type VoiceApi = (
  action: string,
  payload?: Record<string, unknown>,
  identity?: VoiceRoomIdentity,
) => Promise<Record<string, unknown>>;

type VoiceParticipant = {
  playerId: string;
  name: string;
  publisherSessionId: string;
};

type VoiceTrackResult = {
  mid: string;
  sessionId?: string;
  trackName?: string;
};

/** Give players actionable guidance for browser microphone failures. */
export function microphoneFailureMessage(error: unknown): string {
  const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return 'Microphone permission was denied. Allow microphone access in your browser and retry.';
  }
  if (name === 'OverconstrainedError') {
    return 'The selected microphone is unavailable. Choose another microphone in Settings and retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was found. Connect a microphone and retry.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'The microphone could not be opened. Check whether another application is using it.';
  }
  return error instanceof Error ? error.message : 'Could not join voice chat.';
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const ICE_GATHER_TIMEOUT_MS = 12_000;
const PEER_CONNECT_TIMEOUT_MS = 15_000;
const PARTICIPANT_POLL_MS = 2_500;

/**
 * Optional room voice. Browser media connects only to Cloudflare Realtime SFU;
 * no player-to-player PeerConnection or signaling exists in this class.
 */
export class RoomVoiceChat {
  private publisher: RTCPeerConnection | null = null;
  private subscriber: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private localTrack: MediaStreamTrack | null = null;
  private identity: VoiceRoomIdentity | null = null;
  private publisherSessionId = '';
  private subscriberSessionId = '';
  private pollTimer: number | null = null;
  private syncInFlight = false;
  private closed = true;
  private generation = 0;
  private microphoneRequest: AbortController | null = null;
  private voiceJoinRequest: Promise<Record<string, unknown>> | null = null;
  private closingRequest: Promise<void> = Promise.resolve();
  private subscribedPublishers = new Set<string>();
  private remoteAudio = new Map<string, HTMLAudioElement>();
  private blockedAudio = new Set<HTMLAudioElement>();
  private trackOwnersByMid = new Map<string, { publisherSessionId: string; playerId: string; name: string }>();
  private state: VoiceChatState = {
    status: 'off',
    joined: false,
    muted: false,
    playbackBlocked: false,
    participants: 0,
    message: 'Voice off',
  };

  constructor(
    private readonly request: VoiceApi,
    private readonly onState: (state: VoiceChatState) => void,
  ) {}

  public getState(): VoiceChatState {
    return { ...this.state };
  }

  public get isJoined(): boolean {
    return this.state.joined;
  }

  public async join(identity: VoiceRoomIdentity, microphoneDeviceId = ''): Promise<void> {
    if (this.state.joined || this.state.status === 'connecting') return;
    if (!identity.roomCode || !identity.selfId || !identity.voiceToken) {
      throw new Error('Join a server room before enabling voice chat.');
    }
    const generation = ++this.generation;
    this.closed = false;
    this.setState({
      status: 'connecting',
      joined: false,
      muted: false,
      participants: 1,
      message: 'Requesting microphone…',
    });

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access requires a supported browser and a secure connection.');
      }
      // Request permission in the user's click activation window.
      const controller = this.microphoneRequest = new AbortController();
      const stream = await requestMicrophone(microphoneDeviceId, 30_000, controller.signal);
      if (this.microphoneRequest === controller) this.microphoneRequest = null;
      // Browser permission prompts outlive the room that requested them.
      if (generation !== this.generation) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      this.localStream = stream;
      this.localTrack = stream.getAudioTracks()[0] ?? null;
      if (!this.localTrack) throw new Error('No microphone audio track was found.');
      this.identity = { ...identity };
      this.localTrack.addEventListener('ended', () => {
        if (generation === this.generation && !this.closed) {
          void this.fail('Microphone disconnected. Rejoin voice when it is available.');
        }
      }, { once: true });

      // A previous join may still be creating server sessions after cancellation.
      // Finish its cleanup before publishing a replacement for this player.
      await this.closingRequest;
      if (generation !== this.generation) return;
      const joining = this.request('join', undefined, identity);
      this.voiceJoinRequest = joining;
      const sessions = await joining;
      if (generation !== this.generation) return;
      this.publisherSessionId = this.requiredString(sessions.publisherSessionId, 'publisher session');
      this.subscriberSessionId = this.requiredString(sessions.subscriberSessionId, 'subscriber session');
      const iceConfig = await this.request('ice-servers');
      if (generation !== this.generation) return;
      const iceServers = Array.isArray(iceConfig.iceServers)
        ? (iceConfig.iceServers as RTCIceServer[])
        : ICE_SERVERS;

      this.publisher = new RTCPeerConnection({
        bundlePolicy: 'max-bundle',
        iceServers,
      });
      this.subscriber = new RTCPeerConnection({
        bundlePolicy: 'max-bundle',
        iceServers,
      });
      this.subscriber.addEventListener('track', (event) => {
        if (generation === this.generation) this.handleRemoteTrack(event);
      });
      this.publisher.addEventListener('connectionstatechange', () => {
        if (generation !== this.generation) return;
        if (this.publisher?.connectionState === 'failed') {
          void this.fail('Voice connection failed. Rejoin voice.');
        }
      });
      this.subscriber.addEventListener('connectionstatechange', () => {
        if (generation !== this.generation) return;
        if (this.subscriber?.connectionState === 'failed') {
          void this.fail('Voice receive connection failed. Rejoin voice.');
        }
      });

      const transceiver = this.publisher.addTransceiver(this.localTrack, {
        direction: 'sendonly',
      });
      const offer = await this.publisher.createOffer();
      if (generation !== this.generation) return;
      await this.publisher.setLocalDescription(offer);
      if (generation !== this.generation) return;
      await this.waitForIceGathering(this.publisher);
      if (generation !== this.generation) return;
      if (!this.publisher.localDescription?.sdp || transceiver.mid === null) {
        throw new Error('The browser could not prepare microphone audio.');
      }

      const published = await this.request('publish', {
        mid: transceiver.mid,
        sessionDescription: {
          type: this.publisher.localDescription.type,
          sdp: this.publisher.localDescription.sdp,
        },
      });
      if (generation !== this.generation) return;
      const answer = published.sessionDescription as RTCSessionDescriptionInit | undefined;
      if (!answer?.sdp || answer.type !== 'answer') {
        throw new Error('The voice server returned an invalid microphone answer.');
      }
      await this.publisher.setRemoteDescription(answer);
      if (generation !== this.generation) return;
      await this.waitForConnection(this.publisher);
      if (generation !== this.generation) return;

      this.setState({
        status: 'live',
        joined: true,
        muted: false,
        participants: 1,
        message: 'Voice live',
      });
      void this.syncParticipants();
      this.schedulePoll();
    } catch (error) {
      if (generation !== this.generation) return;
      void this.cleanup();
      const message = microphoneFailureMessage(error);
      this.setState({
        status: 'error',
        joined: false,
        muted: false,
        participants: 0,
        message,
      });
      throw error;
    }
  }

  public toggleMute(): void {
    if (!this.state.joined || !this.localTrack) return;
    this.localTrack.enabled = !this.localTrack.enabled;
    // The next deliberate tap also retries remote audio playback when a browser
    // initially blocks autoplay for a late-arriving WebRTC track.
    if (this.localTrack.enabled) {
      this.enablePlayback();
    }
    this.setState({
      muted: !this.localTrack.enabled,
      message: this.localTrack.enabled ? 'Voice live' : 'Microphone muted',
    });
  }

  /** Retry remote audio directly in a user gesture to satisfy autoplay policies. */
  public enablePlayback(): void {
    for (const audio of this.blockedAudio) this.playRemoteAudio(audio);
  }

  private playRemoteAudio(audio: HTMLAudioElement): void {
    const generation = this.generation;
    void audio.play().then(() => {
      if (generation !== this.generation) return;
      if (this.blockedAudio.delete(audio)) this.setState({ playbackBlocked: this.blockedAudio.size > 0 });
    }).catch(() => {
      if (generation !== this.generation || !Array.from(this.remoteAudio.values()).includes(audio)) return;
      this.blockedAudio.add(audio);
      this.setState({ playbackBlocked: true });
    });
  }

  private forgetAudio(audio: HTMLAudioElement): void {
    if (this.blockedAudio.delete(audio)) this.setState({ playbackBlocked: this.blockedAudio.size > 0 });
  }

  public async leave(): Promise<void> {
    const closing = this.cleanup();
    this.setState({
      status: 'off',
      joined: false,
      muted: false,
      participants: 0,
      message: 'Voice off',
    });
    await closing;
  }

  private async syncParticipants(): Promise<void> {
    if (this.closed || !this.state.joined || this.syncInFlight || !this.identity || !this.subscriber) return;
    const generation = this.generation;
    this.syncInFlight = true;
    try {
      const data = await this.request('participants');
      if (generation !== this.generation) return;
      const members = Array.isArray(data.participants)
        ? (data.participants as VoiceParticipant[])
        : [];
      const others = members.filter((member) =>
        member.playerId !== this.identity?.selfId &&
        typeof member.publisherSessionId === 'string' &&
        member.publisherSessionId.length > 0
      );
      const current = new Set(others.map((member) => member.publisherSessionId));
      const departed = Array.from(this.subscribedPublishers).filter((sessionId) =>
        !current.has(sessionId)
      );
      if (departed.length > 0) {
        const departedIds = new Set(departed);
        const departedMembers = Array.from(this.trackOwnersByMid.values())
          .filter((owner) => departedIds.has(owner.publisherSessionId));
        const publisherIds = Array.from(new Set(
          departedMembers.map((owner) => owner.playerId)
        ));
        if (publisherIds.length > 0) {
          await this.request('unsubscribe', { publisherIds });
          if (generation !== this.generation) return;
        }
        for (const sessionId of departed) {
          const audio = this.remoteAudio.get(sessionId);
          audio?.pause();
          if (audio) {
            this.forgetAudio(audio);
            audio.srcObject = null;
            audio.remove();
            this.remoteAudio.delete(sessionId);
          }
          this.subscribedPublishers.delete(sessionId);
        }
        for (const [mid, owner] of this.trackOwnersByMid) {
          if (departedIds.has(owner.publisherSessionId)) this.trackOwnersByMid.delete(mid);
        }
      }

      const fresh = others.filter((member) =>
        !this.subscribedPublishers.has(member.publisherSessionId)
      );
      this.setState({
        participants: 1 + current.size,
        message: this.state.muted ? 'Microphone muted' : 'Voice live',
      });
      if (fresh.length > 0) await this.subscribe(fresh);
    } catch (error) {
      if (generation === this.generation) {
        const message = error instanceof Error ? error.message : 'Voice room sync failed.';
        this.setState({ message });
      }
    } finally {
      if (generation === this.generation) this.syncInFlight = false;
    }
  }

  private async subscribe(members: VoiceParticipant[]): Promise<void> {
    const generation = this.generation;
    const response = await this.request('subscribe', {
      publishers: members.map((member) => ({
        playerId: member.playerId,
        publisherSessionId: member.publisherSessionId,
      })),
    });
    if (generation !== this.generation) return;
    const tracks = Array.isArray(response.tracks)
      ? (response.tracks as VoiceTrackResult[])
      : [];
    for (const track of tracks) {
      if (typeof track.mid !== 'string' || typeof track.sessionId !== 'string') continue;
      const owner = members.find((member) =>
        member.publisherSessionId === track.sessionId
      );
      this.trackOwnersByMid.set(track.mid, {
        publisherSessionId: track.sessionId,
        playerId: owner?.playerId ?? '',
        name: owner?.name ?? 'Opponent',
      });
    }

    const description = response.sessionDescription as RTCSessionDescriptionInit | undefined;
    if (response.requiresImmediateRenegotiation === true && description?.type === 'offer' && description.sdp) {
      await this.subscriber!.setRemoteDescription(description);
      if (generation !== this.generation) return;
      const answer = await this.subscriber!.createAnswer();
      if (generation !== this.generation) return;
      await this.subscriber!.setLocalDescription(answer);
      if (generation !== this.generation) return;
      await this.waitForIceGathering(this.subscriber!);
      if (generation !== this.generation) return;
      if (!this.subscriber!.localDescription?.sdp) {
        throw new Error('The browser could not answer the voice subscription.');
      }
      await this.request('renegotiate', {
        sessionDescription: {
          type: this.subscriber!.localDescription.type,
          sdp: this.subscriber!.localDescription.sdp,
        },
      });
      if (generation !== this.generation) return;
      await this.waitForConnection(this.subscriber!);
      if (generation !== this.generation) return;
    }

    for (const member of members) this.subscribedPublishers.add(member.publisherSessionId);
  }

  private handleRemoteTrack(event: RTCTrackEvent): void {
    if (this.closed) return;
    const mid = event.transceiver.mid;
    const owner = mid ? this.trackOwnersByMid.get(mid) : undefined;
    const key = owner?.publisherSessionId || (mid ? 'voice-' + mid : 'voice-' + crypto.randomUUID());
    let audio = this.remoteAudio.get(key);
    if (!audio) {
      audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', '');
      audio.preload = 'none';
      audio.setAttribute('aria-label', 'Voice from ' + (owner?.name ?? 'Opponent'));
      document.body.appendChild(audio);
      this.remoteAudio.set(key, audio);
    }
    const stream = new MediaStream([event.track]);
    audio.srcObject = stream;
    this.playRemoteAudio(audio);
    const currentAudio = audio;
    event.track.addEventListener('ended', () => {
      if (currentAudio.srcObject !== stream) return;
      this.forgetAudio(currentAudio);
      currentAudio.pause();
      currentAudio.srcObject = null;
      currentAudio.remove();
      this.remoteAudio.delete(key);
    }, { once: true });
  }

  private schedulePoll(): void {
    if (this.closed || !this.state.joined) return;
    const generation = this.generation;
    this.pollTimer = window.setTimeout(async () => {
      await this.syncParticipants();
      if (generation === this.generation) this.schedulePoll();
    }, PARTICIPANT_POLL_MS);
  }

  private async waitForIceGathering(peer: RTCPeerConnection): Promise<void> {
    if (peer.iceGatheringState === 'complete') return;
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error('Voice network setup timed out while gathering ICE candidates.'));
      }, ICE_GATHER_TIMEOUT_MS);
      const changed = () => {
        if (peer.iceGatheringState !== 'complete') return;
        cleanup();
        resolve();
      };
      const cleanup = () => {
        window.clearTimeout(timeout);
        peer.removeEventListener('icegatheringstatechange', changed);
      };
      peer.addEventListener('icegatheringstatechange', changed);
      changed();
    });
  }

  private async waitForConnection(peer: RTCPeerConnection): Promise<void> {
    if (peer.connectionState === 'connected') return;
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        reject(new Error('Voice server did not connect. Check your network and try again.'));
      }, PEER_CONNECT_TIMEOUT_MS);
      const changed = () => {
        if (peer.connectionState === 'connected') {
          cleanup();
          resolve();
        } else if (peer.connectionState === 'failed' || peer.connectionState === 'closed') {
          cleanup();
          reject(new Error('Could not connect to the voice server.'));
        }
      };
      const cleanup = () => {
        window.clearTimeout(timeout);
        peer.removeEventListener('connectionstatechange', changed);
      };
      peer.addEventListener('connectionstatechange', changed);
      changed();
    });
  }

  private requiredString(value: unknown, label: string): string {
    if (typeof value !== 'string' || value.length === 0) {
      throw new Error('The voice server did not return a valid ' + label + '.');
    }
    return value;
  }

  private async cleanup(): Promise<void> {
    this.generation++;
    this.microphoneRequest?.abort();
    this.microphoneRequest = null;
    this.closed = true;
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    const identity = this.identity;
    const joining = this.voiceJoinRequest;
    this.voiceJoinRequest = null;
    this.publisher?.close();
    this.subscriber?.close();
    this.publisher = null;
    this.subscriber = null;
    for (const audio of this.remoteAudio.values()) {
      audio.pause();
      audio.srcObject = null;
      audio.remove();
    }
    this.remoteAudio.clear();
    this.blockedAudio.clear();
    this.state = { ...this.state, playbackBlocked: false };
    this.trackOwnersByMid.clear();
    this.subscribedPublishers.clear();
    for (const track of this.localStream?.getTracks() ?? []) track.stop();
    this.localStream = null;
    this.localTrack = null;
    this.identity = null;
    this.publisherSessionId = '';
    this.subscriberSessionId = '';
    this.syncInFlight = false;
    if (identity && joining) {
      this.closingRequest = this.closingRequest.then(async () => {
        try {
          await joining;
        } catch {
          // A failed join may still have allocated server resources.
        }
        try {
          await this.request('leave', undefined, identity);
        } catch {
          // Local media is already stopped even if the server is offline.
        }
      });
    }
    await this.closingRequest;
  }

  private async fail(message: string): Promise<void> {
    if (this.closed) return;
    void this.cleanup();
    this.setState({
      status: 'error',
      joined: false,
      muted: false,
      participants: 0,
      message,
    });
  }

  private setState(patch: Partial<VoiceChatState>): void {
    this.state = { ...this.state, ...patch };
    this.onState({ ...this.state });
  }
}
