export type VoiceChatStatus = 'off' | 'connecting' | 'live' | 'error';

export interface VoiceChatState {
  status: VoiceChatStatus;
  joined: boolean;
  muted: boolean;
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
  private closed = false;
  private subscribedPublishers = new Set<string>();
  private remoteAudio = new Map<string, HTMLAudioElement>();
  private trackOwnersByMid = new Map<string, { publisherSessionId: string; playerId: string; name: string }>();
  private state: VoiceChatState = {
    status: 'off',
    joined: false,
    muted: false,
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

  public async join(identity: VoiceRoomIdentity): Promise<void> {
    if (this.state.joined || this.state.status === 'connecting') return;
    if (!identity.roomCode || !identity.selfId || !identity.voiceToken) {
      throw new Error('Join a server room before enabling voice chat.');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser does not provide microphone access.');
    }

    // Request microphone permission immediately during the user's click.
    const capture = navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    void capture.catch(() => undefined);
    this.setState({
      status: 'connecting',
      joined: false,
      muted: false,
      participants: 1,
      message: 'Requesting microphone…',
    });

    try {
      const stream = await capture;
      this.localStream = stream;
      this.localTrack = stream.getAudioTracks()[0] ?? null;
      if (!this.localTrack) throw new Error('No microphone audio track was found.');
      this.identity = { ...identity };
      this.localTrack.addEventListener('ended', () => {
        if (this.state.joined && !this.closed) {
          void this.fail('Microphone disconnected. Rejoin voice when it is available.');
        }
      }, { once: true });

      const sessions = await this.request('join');
      this.publisherSessionId = this.requiredString(sessions.publisherSessionId, 'publisher session');
      this.subscriberSessionId = this.requiredString(sessions.subscriberSessionId, 'subscriber session');
      const iceConfig = await this.request('ice-servers');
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
      this.subscriber.addEventListener('track', (event) => this.handleRemoteTrack(event));
      this.publisher.addEventListener('connectionstatechange', () => {
        if (this.closed) return;
        if (this.publisher?.connectionState === 'failed') {
          void this.fail('Voice connection failed. Rejoin voice.');
        }
      });
      this.subscriber.addEventListener('connectionstatechange', () => {
        if (this.closed) return;
        if (this.subscriber?.connectionState === 'failed') {
          void this.fail('Voice receive connection failed. Rejoin voice.');
        }
      });

      const transceiver = this.publisher.addTransceiver(this.localTrack, {
        direction: 'sendonly',
      });
      const offer = await this.publisher.createOffer();
      await this.publisher.setLocalDescription(offer);
      await this.waitForIceGathering(this.publisher);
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
      const answer = published.sessionDescription as RTCSessionDescriptionInit | undefined;
      if (!answer?.sdp || answer.type !== 'answer') {
        throw new Error('The voice server returned an invalid microphone answer.');
      }
      await this.publisher.setRemoteDescription(answer);
      await this.waitForConnection(this.publisher);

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
      await this.cleanup(true);
      const message = error instanceof Error ? error.message : 'Could not join voice chat.';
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
      for (const audio of this.remoteAudio.values()) {
        void audio.play().catch(() => undefined);
      }
    }
    this.setState({
      muted: !this.localTrack.enabled,
      message: this.localTrack.enabled ? 'Voice live' : 'Microphone muted',
    });
  }

  public async leave(): Promise<void> {
    if (!this.identity && !this.localStream && !this.publisher && !this.subscriber) {
      this.setState({
        status: 'off',
        joined: false,
        muted: false,
        participants: 0,
        message: 'Voice off',
      });
      return;
    }
    await this.cleanup(true);
    this.setState({
      status: 'off',
      joined: false,
      muted: false,
      participants: 0,
      message: 'Voice off',
    });
  }

  private async syncParticipants(): Promise<void> {
    if (this.closed || !this.state.joined || this.syncInFlight || !this.identity || !this.subscriber) return;
    this.syncInFlight = true;
    try {
      const data = await this.request('participants');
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
        }
        for (const sessionId of departed) {
          const audio = this.remoteAudio.get(sessionId);
          audio?.pause();
          if (audio) {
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
      if (!this.closed) {
        const message = error instanceof Error ? error.message : 'Voice room sync failed.';
        this.setState({ message });
      }
    } finally {
      this.syncInFlight = false;
    }
  }

  private async subscribe(members: VoiceParticipant[]): Promise<void> {
    const response = await this.request('subscribe', {
      publishers: members.map((member) => ({
        playerId: member.playerId,
        publisherSessionId: member.publisherSessionId,
      })),
    });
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
      const answer = await this.subscriber!.createAnswer();
      await this.subscriber!.setLocalDescription(answer);
      await this.waitForIceGathering(this.subscriber!);
      if (!this.subscriber!.localDescription?.sdp) {
        throw new Error('The browser could not answer the voice subscription.');
      }
      await this.request('renegotiate', {
        sessionDescription: {
          type: this.subscriber!.localDescription.type,
          sdp: this.subscriber!.localDescription.sdp,
        },
      });
      await this.waitForConnection(this.subscriber!);
    }

    for (const member of members) this.subscribedPublishers.add(member.publisherSessionId);
  }

  private handleRemoteTrack(event: RTCTrackEvent): void {
    if (this.closed) return;
    const mid = event.transceiver.mid;
    const owner = mid ? this.trackOwnersByMid.get(mid) : undefined;
    const key = owner?.publisherSessionId || (mid ? 'voice-' + mid : 'voice-' + crypto.randomUUID());
    const existing = this.remoteAudio.get(key);
    if (existing) {
      existing.srcObject = new MediaStream([event.track]);
      void existing.play().catch(() => undefined);
      return;
    }
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.setAttribute('playsinline', '');
    audio.preload = 'none';
    audio.setAttribute('aria-label', 'Voice from ' + (owner?.name ?? 'Opponent'));
    audio.srcObject = new MediaStream([event.track]);
    document.body.appendChild(audio);
    this.remoteAudio.set(key, audio);
    void audio.play().catch(() => {
      this.setState({ message: 'Voice connected. Tap Unmute or enable audio playback.' });
    });
    event.track.addEventListener('ended', () => {
      audio.pause();
      audio.srcObject = null;
      audio.remove();
      this.remoteAudio.delete(key);
    }, { once: true });
  }

  private schedulePoll(): void {
    if (this.closed || !this.state.joined) return;
    this.pollTimer = window.setTimeout(async () => {
      await this.syncParticipants();
      this.schedulePoll();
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

  private async cleanup(notifyServer: boolean): Promise<void> {
    this.closed = true;
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    const identity = this.identity;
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
    this.trackOwnersByMid.clear();
    this.subscribedPublishers.clear();
    for (const track of this.localStream?.getTracks() ?? []) track.stop();
    this.localStream = null;
    this.localTrack = null;
    if (notifyServer && identity) {
      try {
        await this.request('leave');
      } catch {
        // Closing the peer connections still stops local media if cleanup is offline.
      }
    }
    this.identity = null;
    this.publisherSessionId = '';
    this.subscriberSessionId = '';
    this.closed = false;
    this.syncInFlight = false;
  }

  private async fail(message: string): Promise<void> {
    if (this.closed) return;
    await this.cleanup(true);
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
