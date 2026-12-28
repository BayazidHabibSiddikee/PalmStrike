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
  matchId: string;
}

export interface VoiceRequestScope extends VoiceRoomIdentity { attemptId: number }

type VoiceApi = (
  scope: VoiceRequestScope,
  action: string,
  payload?: Record<string, unknown>,
  signal?: AbortSignal,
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
  private identity: VoiceRequestScope | null = null;
  private generation = 0;
  private attemptAbort: AbortController | null = null;
  private joinRequested = false;
  private publisherSessionId = '';
  private subscriberSessionId = '';
  private pollTimer: number | null = null;
  private syncInFlight = false;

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

  public get isActive(): boolean { return this.identity !== null; }

  public matchesRoom(room: VoiceRoomIdentity): boolean {
    const scope=this.identity;
    return !!scope&&scope.roomCode===room.roomCode&&scope.selfId===room.selfId&&
      scope.voiceToken===room.voiceToken&&scope.matchId===room.matchId;
  }

  private current(scope: VoiceRequestScope): boolean { return this.identity === scope; }

  private assertCurrent(scope: VoiceRequestScope): void {
    if(!this.current(scope))throw new Error('Voice attempt cancelled.');
  }

  private async call(scope:VoiceRequestScope,action:string,payload?:Record<string,unknown>):Promise<Record<string,unknown>>{
    this.assertCurrent(scope);
    const result=await this.request(scope,action,payload,this.attemptAbort?.signal);
    this.assertCurrent(scope);
    return result;
  }

  public async join(identity: VoiceRoomIdentity): Promise<void> {
    if (this.isActive) return;
    if (!identity.roomCode || !identity.selfId || !identity.voiceToken || !identity.matchId) {
      throw new Error('Join a server room before enabling voice chat.');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser does not provide microphone access.');
    }

    const scope:VoiceRequestScope={...identity,attemptId:++this.generation};
    this.identity=scope;
    this.attemptAbort=new AbortController();
    this.joinRequested=false;
    // Request microphone permission immediately during the user's click.
    this.setState({status:'connecting',joined:false,muted:false,participants:1,message:'Requesting microphone…'});
    try {
      const capture = navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      const stream = await capture;
      if(!this.current(scope)){
        for(const track of stream.getTracks())track.stop();
        return;
      }
      this.localStream = stream;
      this.localTrack = stream.getAudioTracks()[0] ?? null;
      if (!this.localTrack) throw new Error('No microphone audio track was found.');
      this.localTrack.enabled=false; // no audio transmission before confirmed connection
      this.localTrack.addEventListener('ended', () => {
        if (this.current(scope)) {
          void this.fail(scope,'Microphone disconnected. Rejoin voice when it is available.');
        }
      }, { once: true });

      this.joinRequested=true;
      const sessions = await this.call(scope,'join');
      if(sessions.attemptId!==scope.attemptId)throw new Error('Voice server does not support safe connection attempts.');
      this.publisherSessionId = this.requiredString(sessions.publisherSessionId, 'publisher session');
      this.subscriberSessionId = this.requiredString(sessions.subscriberSessionId, 'subscriber session');
      const iceConfig = await this.call(scope,'ice-servers');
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
      const publisher=this.publisher,subscriber=this.subscriber;
      subscriber.addEventListener('track',(event)=>this.handleRemoteTrack(scope,event));
      this.publisher.addEventListener('connectionstatechange', () => {
        if (!this.current(scope)) return;
        if (publisher.connectionState === 'failed') {
          void this.fail(scope,'Voice connection failed. Rejoin voice.');
        }
      });
      this.subscriber.addEventListener('connectionstatechange', () => {
        if (!this.current(scope)) return;
        if (subscriber.connectionState === 'failed') {
          void this.fail(scope,'Voice receive connection failed. Rejoin voice.');
        }
      });

      const transceiver = publisher.addTransceiver(this.localTrack, {
        direction: 'sendonly',
      });
      const offer = await publisher.createOffer();this.assertCurrent(scope);
      await publisher.setLocalDescription(offer);this.assertCurrent(scope);
      await this.waitForIceGathering(publisher,scope);this.assertCurrent(scope);
      if (!publisher.localDescription?.sdp || transceiver.mid === null) {
        throw new Error('The browser could not prepare microphone audio.');
      }

      const published = await this.call(scope,'publish', {
        mid: transceiver.mid,
        sessionDescription: {
          type: publisher.localDescription.type,
          sdp: publisher.localDescription.sdp,
        },
      });
      const answer = published.sessionDescription as RTCSessionDescriptionInit | undefined;
      if (!answer?.sdp || answer.type !== 'answer') {
        throw new Error('The voice server returned an invalid microphone answer.');
      }
      await publisher.setRemoteDescription(answer);this.assertCurrent(scope);
      await this.waitForConnection(publisher,scope);this.assertCurrent(scope);
      this.localTrack.enabled=true;

      this.setState({
        status: 'live',
        joined: true,
        muted: false,
        participants: 1,
        message: 'Voice live',
      });
      void this.syncParticipants(scope);
      this.schedulePoll(scope);
    } catch (error) {
      if(!this.current(scope))return;
      const cleanup=this.cleanup(scope);
      const message = error instanceof Error ? error.message : 'Could not join voice chat.';
      this.setState({
        status: 'error',
        joined: false,
        muted: false,
        participants: 0,
        message,
      });
      void cleanup;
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
    const scope=this.identity;
    const completion=scope?this.cleanup(scope):Promise.resolve();
    this.setState({status:'off',joined:false,muted:false,participants:0,message:'Voice off'});
    await completion;
  }

  private async syncParticipants(scope:VoiceRequestScope): Promise<void> {
    if (!this.current(scope) || !this.state.joined || this.syncInFlight || !this.subscriber) return;
    this.syncInFlight = true;
    try {
      const data = await this.call(scope,'participants');
      const members = Array.isArray(data.participants)
        ? (data.participants as VoiceParticipant[])
        : [];
      const others = members.filter((member) =>
        member.playerId !== scope.selfId &&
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
          await this.call(scope,'unsubscribe', { publisherIds });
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
      if (fresh.length > 0) await this.subscribe(scope,fresh);
    } catch (error) {
      if (this.current(scope)) {
        const message = error instanceof Error ? error.message : 'Voice room sync failed.';
        // An unknown negotiation outcome must not create duplicate subscriptions.
        void this.fail(scope,message);
      }
    } finally {
      if(this.current(scope))this.syncInFlight = false;
    }
  }

  private async subscribe(scope:VoiceRequestScope,members: VoiceParticipant[]): Promise<void> {
    const subscriber=this.subscriber!;
    const response = await this.call(scope,'subscribe', {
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
      await subscriber.setRemoteDescription(description);this.assertCurrent(scope);
      const answer = await subscriber.createAnswer();this.assertCurrent(scope);
      await subscriber.setLocalDescription(answer);this.assertCurrent(scope);
      await this.waitForIceGathering(subscriber,scope);this.assertCurrent(scope);
      if (!subscriber.localDescription?.sdp) {
        throw new Error('The browser could not answer the voice subscription.');
      }
      await this.call(scope,'renegotiate', {
        sessionDescription: {
          type: subscriber.localDescription.type,
          sdp: subscriber.localDescription.sdp,
        },
      });
      await this.waitForConnection(subscriber,scope);this.assertCurrent(scope);
    }

    for (const member of members) this.subscribedPublishers.add(member.publisherSessionId);
  }

  private handleRemoteTrack(scope:VoiceRequestScope,event: RTCTrackEvent): void {
    if (!this.current(scope)) {event.track.stop();return;}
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
      if(this.current(scope))this.setState({ message: 'Voice connected. Tap Unmute or enable audio playback.' });
    });
    event.track.addEventListener('ended', () => {
      audio.pause();
      audio.srcObject = null;
      audio.remove();
      if(this.current(scope)&&this.remoteAudio.get(key)===audio)this.remoteAudio.delete(key);
    }, { once: true });
  }

  private schedulePoll(scope:VoiceRequestScope): void {
    if (!this.current(scope) || !this.state.joined) return;
    this.pollTimer = window.setTimeout(async () => {
      if(!this.current(scope))return;
      await this.syncParticipants(scope);
      this.schedulePoll(scope);
    }, PARTICIPANT_POLL_MS);
  }

  private async waitForIceGathering(peer: RTCPeerConnection,scope:VoiceRequestScope): Promise<void> {
    this.assertCurrent(scope);
    const signal=this.attemptAbort!.signal;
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
        signal.removeEventListener('abort',aborted);
      };
      const aborted=()=>{cleanup();reject(new Error('Voice attempt cancelled.'));};
      signal.addEventListener('abort',aborted,{once:true});
      peer.addEventListener('icegatheringstatechange', changed);
      changed();
    });
  }

  private async waitForConnection(peer: RTCPeerConnection,scope:VoiceRequestScope): Promise<void> {
    this.assertCurrent(scope);
    const signal=this.attemptAbort!.signal;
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
        signal.removeEventListener('abort',aborted);
      };
      const aborted=()=>{cleanup();reject(new Error('Voice attempt cancelled.'));};
      signal.addEventListener('abort',aborted,{once:true});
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

  private async cleanup(scope:VoiceRequestScope): Promise<void> {
    if(!this.current(scope))return;
    // Invalidate first; never let late callbacks act on a newer attempt.
    this.identity=null;
    this.generation++;
    this.attemptAbort?.abort();
    this.attemptAbort=null;
    const notifyServer=this.joinRequested;
    this.joinRequested=false;
    if(this.pollTimer!==null)window.clearTimeout(this.pollTimer);
    this.pollTimer=null;
    this.publisher?.close();
    this.subscriber?.close();
    this.publisher=this.subscriber=null;
    for(const audio of this.remoteAudio.values()){audio.pause();audio.srcObject=null;audio.remove();}
    this.remoteAudio.clear();this.trackOwnersByMid.clear();this.subscribedPublishers.clear();
    for(const track of this.localStream?.getTracks()??[])track.stop();
    this.localStream=null;this.localTrack=null;
    this.publisherSessionId=this.subscriberSessionId='';
    this.syncInFlight=false;
    if(notifyServer){
      try {await this.request(scope,'leave');}
      catch { /* Local media already stopped; server disconnect and attempt validation handle remote cleanup. */ }
    }
  }

  private async fail(scope:VoiceRequestScope,message:string): Promise<void> {
    if(!this.current(scope))return;
    const completion=this.cleanup(scope);
    this.setState({status:'error',joined:false,muted:false,participants:0,message});
    await completion;
  }

  private setState(patch: Partial<VoiceChatState>): void {
    this.state = { ...this.state, ...patch };
    this.onState({ ...this.state });
  }
}
