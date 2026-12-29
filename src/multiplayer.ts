import {cleanDuelChatText,DuelChatHistory,type DuelChatSnapshot} from './game/duelChat.ts';
import { PeerBout, validCombatPacket, type BoutControl, type BoutStamp, type BoutClock } from './game/peerBout.ts';
import {
  ArenaId,
  FighterStyleId,
  GroupMemberRole,
  GroupRoomMember,
  MoveType,
} from './types.ts';

export const MAX_ROOM_PLAYERS = 8;

export type NetRole = 'none' | 'host' | 'guest';

export type NetStatus =
  | 'idle'
  | 'creating'
  | 'waiting_answer'
  | 'joining'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'disconnected';

export type NetSignalMode = 'local_code' | 'token' | 'ws';

export interface NetActionMsg extends Partial<BoutStamp> {
  type: 'combat_action';
  action: MoveType;
  sequence: number;
  pressed?: boolean;
  position: [number, number, number];
  rotation: number;
}

export interface NetPoseMsg extends Partial<BoutStamp> {
  type: 'pose';
  position: [number, number, number];
  rotation: number;
  blocking: boolean;
  strongGuard: boolean;
}

export interface NetStateSyncMsg extends BoutClock {
  type: 'state_sync';
  p1Hp: number;
  p2Hp: number;
  p1Chi: number;
  p1ChiReserve?:boolean;
  p2Chi: number;
  p2ChiReserve?:boolean;
  p1Guard: number;
  p2Guard: number;
  p1Rounds: number;
  p2Rounds: number;
  roundNumber: number;
  roundTimer: number;
  p1Pos: [number, number, number];
  p2Pos: [number, number, number];
  p1Combo: number;
  p2Combo: number;
  p1Finisher: boolean;
  p2Finisher: boolean;
  banner: string;
}

export interface NetMetaMsg {
  type: 'player_meta';
  name: string;
  styleId: FighterStyleId;
  arenaId: ArenaId;
}

export interface NetControlMsg {
  type: 'rematch' | 'start_match' | 'ready';
  ready?: boolean;
}

export interface NetPingMsg {
  type: 'ping' | 'pong';
  ts: number;
}

export interface NetRosterSyncMsg {
  type: 'roster_sync';
  members: GroupRoomMember[];
}

export type NetMessage =
  | NetActionMsg
  | NetPoseMsg
  | NetStateSyncMsg
  | NetMetaMsg
  | NetControlMsg
  | NetPingMsg
  | NetRosterSyncMsg
  | {type:'duel_chat';boutId:string;text:string}
  | BoutControl;

export interface NetSnapshot {
  role: NetRole;
  status: NetStatus;
  signalMode: NetSignalMode;
  roomCode: string;
  offerToken: string;
  answerToken: string;
  inviteUrl: string;
  rttMs: number;
  error: string;
  localName: string;
  peerName: string;
  peerStyle: FighterStyleId;
  peerReady: boolean;
  roster: GroupRoomMember[];
  maxPlayers: number;
  myGroupRole: GroupMemberRole | 'none';
}

interface SignalEnvelope {
  r: string;
  s: RTCSessionDescriptionInit;
}

interface BroadcastPacket {
  room: string;
  from: string;
  to?: string;
  kind: 'join_req' | 'offer' | 'answer' | 'ice' | 'room_full';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface PeerLink {
  id: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  name: string;
  styleId: FighterStyleId;
  wins: number;
  rttMs: number;
  ready: boolean;
  mode: NetSignalMode;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

function encodeToken(payload: object): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeToken<T>(token: string): T {
  const clean = token.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

function waitForIceComplete(pc: RTCPeerConnection, timeoutMs = 4500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      window.clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

export function normalizeRoomCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

/**
 * Free peer-to-peer WebRTC DataChannel manager supporting both 1v1 duels and
 * 2-8 player Group Arena / King-of-the-Hill rotation rooms over three signaling paths:
 *  1. Same-browser instant 6-char room code via BroadcastChannel (zero server).
 *  2. Cross-device zero-server Invite / Answer tokens (copy/paste or URL link).
 *  3. Optional custom WebSocket signaling URL (e.g., free Cloudflare Worker + Durable Objects).
 */
export class MultiplayerManager {
  public role: NetRole = 'none';
  public status: NetStatus = 'idle';
  public signalMode: NetSignalMode = 'local_code';
  public roomCode = '';
  public offerToken = '';
  public answerToken = '';
  public inviteUrl = '';
  public rttMs = 0;
  public error = '';
  public localName = 'Fighter';
  public localStyle: FighterStyleId = FighterStyleId.BOXING;
  public peerName = 'Friend';
  public peerStyle: FighterStyleId = FighterStyleId.BOXING;
  public peerReady = false;
  public readonly bout = new PeerBout();
  private readonly duelChat=new DuelChatHistory();
  public wsUrl = '';
  public roster: GroupRoomMember[] = [];
  public myGroupRole: GroupMemberRole | 'none' = 'none';

  private readonly peerId = Math.random().toString(36).slice(2, 10);
  // Host: multi-peer map (up to 7 connected guests + host = 8 players). Guest: single link to host.
  private peers = new Map<string, PeerLink>();
  private guestOrder: string[] = [];
  private hostWins = 0;
  // Pre-created manual-token host peer (for single cross-device manual invite fallback)
  private manualHostPeerId = 'manual-guest';
  private bc: BroadcastChannel | null = null;
  private ws: WebSocket | null = null;
  private sequence = 1;
  private pingTimer: number | null = null;
  private joinTimeoutTimer: number | null = null;

  private readonly onMessage: (msg: NetMessage, fromPeerId?: string) => void;
  private readonly onStatusChange: () => void;
  private readonly onConnected?: () => void;

  constructor(
    onMessage: (msg: NetMessage, fromPeerId?: string) => void,
    onStatusChange: () => void,
    onConnected?: () => void,
  ) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
    this.onConnected = onConnected;
  }

  public get isConnected(): boolean {
    if (this.status !== 'connected') return false;
    for (const p of this.peers.values()) {
      if (p.dc?.readyState === 'open') return true;
    }
    return false;
  }

  public get activeChallengerId(): string | null {
    return this.guestOrder[0] ?? null;
  }

  public setLocalProfile(name: string, styleId: FighterStyleId): void {
    const clean = name.trim().slice(0, 18);
    this.localName = clean || 'Fighter';
    this.localStyle = styleId;
    if (this.role === 'host') {
      this.rebuildAndBroadcastRoster();
    } else if (this.isConnected) {
      this.send({
        type: 'player_meta',
        name: this.localName,
        styleId: this.localStyle,
        arenaId: 'training_village' as ArenaId,
      });
    }
    this.onStatusChange();
  }

  public setLocalName(name: string): void {
    this.setLocalProfile(name, this.localStyle);
  }

  public setWsUrl(url: string): void {
    this.wsUrl = url.trim();
  }

  public getSnapshot(): NetSnapshot {
    return {
      role: this.role,
      status: this.status,
      signalMode: this.signalMode,
      roomCode: this.roomCode,
      offerToken: this.offerToken,
      answerToken: this.answerToken,
      inviteUrl: this.inviteUrl,
      rttMs: this.rttMs,
      error: this.error,
      localName: this.localName,
      peerName: this.peerName,
      peerStyle: this.peerStyle,
      peerReady: this.peerReady,
      roster: this.roster,
      maxPlayers: MAX_ROOM_PLAYERS,
      myGroupRole: this.myGroupRole,
    };
  }

  private buildInviteUrl(code: string, offerToken: string): string {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('room', code);
      if (offerToken && offerToken.length < 1800) {
        url.searchParams.set('invite', offerToken);
      } else {
        url.searchParams.delete('invite');
      }
      return url.toString();
    } catch {
      return '';
    }
  }

  private openSignalChannel(code: string): void {
    this.closeSignalChannels();
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(`palmstrike-room-${code}`);
      bc.onmessage = (ev) => {
        const pkt = ev.data as BroadcastPacket;
        if (!pkt || pkt.room !== code || pkt.from === this.peerId) return;
        if (pkt.to && pkt.to !== this.peerId) return;
        void this.handleSignalPacket(pkt);
      };
      this.bc = bc;
    }

    if (this.wsUrl) {
      try {
        const sep = this.wsUrl.includes('?') ? '&' : '?';
        const ws = new WebSocket(`${this.wsUrl}${sep}room=${encodeURIComponent(code)}`);
        ws.onmessage = (ev) => {
          if (this.ws !== ws || typeof ev.data !== 'string' || ev.data.length > 64 * 1024) return;
          try {
            const pkt = JSON.parse(ev.data) as BroadcastPacket;
            if (!pkt || pkt.from === this.peerId) return;
            if (pkt.to && pkt.to !== this.peerId) return;
            void this.handleSignalPacket(pkt);
          } catch {
            // ignore malformed relay packet
          }
        };
        ws.onerror = () => {
          this.setError(
            'Signaling server unreachable. Use same-browser room code or manual invite token.',
          );
        };
        this.ws = ws;
      } catch {
        // Ignore invalid WS URL
      }
    }
  }

  private sendSignal(pkt: Omit<BroadcastPacket, 'room' | 'from'>): void {
    const full: BroadcastPacket = {
      room: this.roomCode,
      from: this.peerId,
      ...pkt,
    };
    try {
      this.bc?.postMessage(full);
    } catch {
      // ignore
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(full));
      } catch {
        // ignore
      }
    }
  }

  private createHostLink(remoteId: string, mode: NetSignalMode): PeerLink {
    const existing = this.peers.get(remoteId);
    if (existing) {
      try {
        existing.dc?.close();
        existing.pc.close();
      } catch {
        // ignore
      }
      this.peers.delete(remoteId);
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    const dc = pc.createDataChannel('palmstrike-combat', { ordered: true });
    const link: PeerLink = {
      id: remoteId,
      pc,
      dc,
      name: `Challenger ${this.peers.size + 1}`,
      styleId: FighterStyleId.BOXING,
      wins: 0,
      rttMs: 0,
      ready: false,
      mode,
    };
    this.peers.set(remoteId, link);
    this.bindPeerEvents(link);
    this.bindChannelEvents(link, dc);
    return link;
  }

  private async handleSignalPacket(pkt: BroadcastPacket): Promise<void> {
    if (pkt.kind === 'room_full' && this.role === 'guest') {
      this.setError(`Room ${this.roomCode} is full (${MAX_ROOM_PLAYERS}/${MAX_ROOM_PLAYERS} players).`);
      return;
    }

    if (pkt.kind === 'join_req' && this.role === 'host') {
      const openCount = Array.from(this.peers.values()).filter(
        (p) => p.dc?.readyState === 'open' || p.pc.connectionState === 'connected',
      ).length;
      if (openCount + 1 >= MAX_ROOM_PLAYERS && !this.peers.has(pkt.from)) {
        this.sendSignal({ kind: 'room_full', to: pkt.from });
        return;
      }

      const mode: NetSignalMode = this.ws ? 'ws' : 'local_code';
      this.signalMode = mode;
      const link = this.createHostLink(pkt.from, mode);
      try {
        const offer = await link.pc.createOffer();
        await link.pc.setLocalDescription(offer);
        await waitForIceComplete(link.pc, 2500);
        if (link.pc.localDescription) {
          this.sendSignal({
            kind: 'offer',
            to: pkt.from,
            sdp: link.pc.localDescription,
          });
        }
        if (this.status !== 'connected') {
          this.status = 'connecting';
        }
        this.onStatusChange();
      } catch (err) {
        this.setError(err instanceof Error ? err.message : 'Failed to offer peer connection.');
      }
      return;
    }

    if (pkt.kind === 'offer' && this.role === 'guest' && pkt.sdp) {
      const guestLink = this.peers.get('host');
      if (guestLink?.pc.remoteDescription) return;
      this.clearJoinTimeout();
      try {
        const link = this.ensureGuestPeer();
        await link.pc.setRemoteDescription(pkt.sdp);
        const answer = await link.pc.createAnswer();
        await link.pc.setLocalDescription(answer);
        await waitForIceComplete(link.pc, 2500);
        if (link.pc.localDescription) {
          this.sendSignal({
            kind: 'answer',
            to: pkt.from,
            sdp: link.pc.localDescription,
          });
          const ansEnv: SignalEnvelope = { r: this.roomCode, s: link.pc.localDescription };
          this.answerToken = encodeToken(ansEnv);
        }
        this.status = 'connecting';
        this.onStatusChange();
      } catch (err) {
        this.setError(err instanceof Error ? err.message : 'Failed to negotiate room answer.');
      }
      return;
    }

    if (pkt.kind === 'answer' && this.role === 'host' && pkt.sdp) {
      const link = this.peers.get(pkt.from);
      if (link && link.pc.signalingState === 'have-local-offer') {
        try {
          await link.pc.setRemoteDescription(pkt.sdp);
          if (this.status !== 'connected') this.status = 'connecting';
          this.error = '';
          this.onStatusChange();
        } catch (err) {
          this.setError(err instanceof Error ? err.message : 'Failed to apply peer answer.');
        }
      }
      return;
    }

    if (pkt.kind === 'ice' && pkt.candidate) {
      const link =
        this.role === 'host' ? this.peers.get(pkt.from) : this.peers.get('host');
      if (link?.pc.remoteDescription) {
        try {
          await link.pc.addIceCandidate(pkt.candidate);
        } catch {
          // Ignore stale trickle candidates
        }
      }
    }
  }

  public async createRoom(): Promise<string> {
    this.disconnect();
    this.role = 'host';
    this.status = 'creating';
    this.signalMode = this.wsUrl ? 'ws' : 'local_code';
    this.roomCode = generateRoomCode();
    this.error = '';
    this.offerToken = '';
    this.answerToken = '';
    this.inviteUrl = '';
    this.peerReady = false;
    this.hostWins = 0;
    this.guestOrder = [];
    this.myGroupRole = 'champion';
    this.rebuildRosterList();
    this.onStatusChange();

    try {
      this.openSignalChannel(this.roomCode);

      // Also prepare a cross-device manual Invite Token link so manual paste works too
      const manualLink = this.createHostLink(this.manualHostPeerId, 'token');
      const offer = await manualLink.pc.createOffer();
      await manualLink.pc.setLocalDescription(offer);
      await waitForIceComplete(manualLink.pc);

      if (!manualLink.pc.localDescription) {
        throw new Error('Could not generate WebRTC offer.');
      }

      const env: SignalEnvelope = { r: this.roomCode, s: manualLink.pc.localDescription };
      this.offerToken = encodeToken(env);
      this.inviteUrl = this.buildInviteUrl(this.roomCode, this.offerToken);
      this.status = 'waiting_answer';
      this.onStatusChange();
      return this.offerToken;
    } catch (err) {
      this.setError(err instanceof Error ? err.message : 'Failed to create room.');
      return '';
    }
  }

  /**
   * Join directly using a 6-character room code (works immediately across
   * 2-8 browser tabs/windows via BroadcastChannel, or across devices when a free
   * Cloudflare Worker + Durable Objects signaling URL is configured).
   */
  public async joinByRoomCode(codeInput: string): Promise<boolean> {
    const code = normalizeRoomCode(codeInput);
    if (code.length !== 6) {
      this.setError('Enter a valid 6-character room code (e.g. A7K9M2).');
      return false;
    }

    this.disconnect();
    this.role = 'guest';
    this.status = 'joining';
    this.signalMode = this.wsUrl ? 'ws' : 'local_code';
    this.roomCode = code;
    this.error = '';
    this.offerToken = '';
    this.answerToken = '';
    this.peerReady = false;
    this.myGroupRole = 'challenger';
    this.onStatusChange();

    this.ensureGuestPeer();
    this.openSignalChannel(code);

    const sendJoin = () => this.sendSignal({ kind: 'join_req' });
    if (this.ws) {
      this.ws.addEventListener('open', () => sendJoin(), { once: true });
    }
    window.setTimeout(sendJoin, 80);

    this.clearJoinTimeout();
    this.joinTimeoutTimer = window.setTimeout(() => {
      if (this.status === 'joining') {
        this.setError(
          `No host answered room ${code}. For cross-device play without a relay server, paste the host's Invite Token below.`,
        );
      }
    }, 3200);

    return true;
  }

  public async joinWithOffer(offerTokenInput: string): Promise<string> {
    this.disconnect();
    this.role = 'guest';
    this.status = 'joining';
    this.signalMode = 'token';
    this.error = '';
    this.offerToken = offerTokenInput.trim();
    this.answerToken = '';
    this.peerReady = false;
    this.myGroupRole = 'challenger';
    this.onStatusChange();

    try {
      const env = decodeToken<SignalEnvelope>(this.offerToken);
      if (!env?.r || !env?.s?.sdp) {
        throw new Error('Invalid invite token. Paste the full host invite token.');
      }
      this.roomCode = normalizeRoomCode(env.r) || 'ROOM01';

      const link = this.ensureGuestPeer();
      link.mode = 'token';
      await link.pc.setRemoteDescription(env.s);
      const answer = await link.pc.createAnswer();
      await link.pc.setLocalDescription(answer);
      await waitForIceComplete(link.pc);

      if (!link.pc.localDescription) {
        throw new Error('Could not generate WebRTC answer.');
      }

      const ansEnv: SignalEnvelope = { r: this.roomCode, s: link.pc.localDescription };
      this.answerToken = encodeToken(ansEnv);
      this.status = 'connecting';
      this.onStatusChange();
      return this.answerToken;
    } catch (err) {
      this.setError(err instanceof Error ? err.message : 'Invalid invite token.');
      return '';
    }
  }

  public async acceptAnswer(answerTokenInput: string): Promise<boolean> {
    const manualLink = this.peers.get(this.manualHostPeerId);
    if (!manualLink || this.role !== 'host') {
      this.setError('Create a room first before pasting an answer.');
      return false;
    }
    try {
      const env = decodeToken<SignalEnvelope>(answerTokenInput);
      if (!env?.s?.sdp || env.s.type !== 'answer') {
        throw new Error('Invalid answer token from guest.');
      }
      this.answerToken = answerTokenInput.trim();
      manualLink.mode = 'token';
      this.signalMode = 'token';
      if (this.status !== 'connected') this.status = 'connecting';
      this.error = '';
      this.onStatusChange();
      await manualLink.pc.setRemoteDescription(env.s);
      return true;
    } catch (err) {
      this.setError(err instanceof Error ? err.message : 'Could not apply answer token.');
      return false;
    }
  }

  private ensureGuestPeer(): PeerLink {
    const existing = this.peers.get('host');
    if (existing) return existing;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const link: PeerLink = {
      id: 'host',
      pc,
      dc: null,
      name: 'Host',
      styleId: FighterStyleId.BOXING,
      wins: 0,
      rttMs: 0,
      ready: false,
      mode: this.signalMode,
    };
    this.peers.set('host', link);
    this.bindPeerEvents(link);
    pc.ondatachannel = (ev) => {
      link.dc = ev.channel;
      this.bindChannelEvents(link, ev.channel);
    };
    return link;
  }

  public recordBoutResult(winner: 'p1' | 'p2'): void {
    if (this.role !== 'host') return;
    if (winner === 'p1') {
      this.hostWins += 1;
      if (this.guestOrder.length > 1) {
        const defeated = this.guestOrder.shift();
        if (defeated) this.guestOrder.push(defeated);
      }
    } else {
      const activeId = this.guestOrder[0];
      const link = activeId ? this.peers.get(activeId) : null;
      if (link) link.wins += 1;
      if (this.guestOrder.length > 1) {
        const rotated = this.guestOrder.shift();
        if (rotated) this.guestOrder.push(rotated);
      }
    }
    this.syncActivePeerInfo();
    this.rebuildAndBroadcastRoster();
    this.onStatusChange();
  }

  public rotateNextChallenger(): void {
    if (this.role !== 'host' || this.guestOrder.length <= 1 || (this.bout.id && this.bout.phase !== 'ended')) return;
    const prev = this.guestOrder.shift();
    if (prev) this.guestOrder.push(prev);
    this.syncActivePeerInfo();
    this.rebuildAndBroadcastRoster();
    this.onStatusChange();
  }

  private syncActivePeerInfo(): void {
    if (this.role === 'host') {
      const activeId = this.guestOrder[0];
      const active = activeId ? this.peers.get(activeId) : null;
      if (active) {
        this.peerName = active.name;
        this.peerStyle = active.styleId;
        this.rttMs = active.rttMs;
      }
    } else {
      const host = this.peers.get('host');
      if (host) {
        this.peerName = host.name;
        this.peerStyle = host.styleId;
        this.rttMs = host.rttMs;
      }
    }
  }

  private rebuildRosterList(): void {
    if (this.role === 'host') {
      const list: GroupRoomMember[] = [
        {
          id: this.peerId,
          name: this.localName || 'Host',
          styleId: this.localStyle,
          role: 'champion',
          wins: this.hostWins,
          rttMs: 0,
          isSelf: true,
        },
      ];
      this.guestOrder.forEach((id, idx) => {
        const link = this.peers.get(id);
        if (!link || link.dc?.readyState !== 'open') return;
        list.push({
          id,
          name: link.name,
          styleId: link.styleId,
          role: idx === 0 ? 'challenger' : 'queued',
          wins: link.wins,
          rttMs: link.rttMs,
          isSelf: false,
        });
      });
      this.roster = list;
      this.myGroupRole = 'champion';
    }
  }

  private rebuildAndBroadcastRoster(): void {
    if (this.role !== 'host') return;
    this.rebuildRosterList();
    this.send({ type: 'roster_sync', members: this.roster });
  }

  public sendAction(
    action: MoveType,
    pos: { x: number; y: number; z: number },
    rotY: number,
    pressed?: boolean,
  ): void {
    this.send({
      type: 'combat_action',
      action,
      sequence: this.sequence++,
      pressed,
      position: [
        Number(pos.x.toFixed(3)),
        Number(pos.y.toFixed(3)),
        Number(pos.z.toFixed(3)),
      ],
      rotation: Number(rotY.toFixed(3)),
    });
  }

  public getDuelChatSnapshot():DuelChatSnapshot {
    const id=this.bout.id;
    const link=this.peers.get(this.bout.peerId);
    const available=!!id&&this.bout.ready&&this.bout.phase!=='waiting'&&this.bout.phase!=='ended'&&link?.dc?.readyState==='open';
    this.duelChat.useBout(available?id:'');
    return this.duelChat.snapshot(available);
  }

  public sendDuelChat(value:string):boolean{
    const snap=this.getDuelChatSnapshot();
    const text=cleanDuelChatText(value);
    const link=this.peers.get(this.bout.peerId);
    const at=performance.now();
    if(!snap.available||!text||!link?.dc||link.dc.bufferedAmount>64*1024||!this.duelChat.canAppend('you',at))return false;
    try{link.dc.send(JSON.stringify({type:'duel_chat',boutId:snap.boutId,text}));}
    catch{return false;}
    this.duelChat.append('you',text,at);
    this.onStatusChange();return true;
  }

  public send(msg: NetMessage, targetPeerId?: string): void {
    // Text chat only travels through sendDuelChat, never the broadcast route.
    if(msg.type==='duel_chat')return;
    if (msg.type === 'combat_action' || msg.type === 'pose') {
      const stamp = this.bout.stamp();
      if (!stamp) return;
      msg = {...msg, ...stamp};
      targetPeerId = this.bout.peerId;
    } else if (msg.type === 'state_sync' || msg.type === 'bout_prepare' ||
      msg.type === 'bout_ready' || msg.type === 'bout_cancel') {
      if (!targetPeerId || targetPeerId !== this.bout.peerId) return;
    }
    const payload = JSON.stringify(msg);
    if (targetPeerId) {
      const link = this.peers.get(targetPeerId);
      if (link?.dc?.readyState === 'open') {
        try {
          link.dc.send(payload);
        } catch {
          // ignore
        }
      }
      return;
    }
    for (const link of this.peers.values()) {
      if (link.dc?.readyState === 'open') {
        try {
          link.dc.send(payload);
        } catch {
          // ignore
        }
      }
    }
  }

  private bindPeerEvents(link: PeerLink): void {
    const pc = link.pc;
    pc.onicecandidate = (ev) => {
      if (ev.candidate && link.mode !== 'token') {
        this.sendSignal({
          kind: 'ice',
          to: link.id === 'host' ? undefined : link.id,
          candidate: ev.candidate.toJSON(),
        });
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        this.clearJoinTimeout();
        this.status = 'connected';
        this.error = '';
        this.startPing();
        this.onStatusChange();
      } else if (pc.connectionState === 'failed') {
        if (this.peers.size <= 1) {
          this.setError(
            'Direct P2P connection failed. Your network may require a TURN relay server.',
          );
        } else {
          this.removePeer(link.id);
        }
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
        this.removePeer(link.id);
      }
    };
  }

  private removePeer(id: string): void {
    const link = this.peers.get(id);
    if (!link) return;
    if (this.bout.peerId === id && this.bout.id) {
      if (this.bout.phase !== 'ended') this.onMessage({type:'bout_cancel',boutId:this.bout.id},id);
      this.bout.clear();
    }
    this.peers.delete(id);
    this.guestOrder = this.guestOrder.filter((g) => g !== id);

    const anyOpen = Array.from(this.peers.values()).some(
      (p) => p.dc?.readyState === 'open',
    );
    if (!anyOpen) {
      this.stopPing();
      if (this.role === 'host') {
        this.rebuildRosterList();
        if (this.status === 'connected') this.status = 'waiting_answer';
      } else if (this.status !== 'idle' && this.status !== 'error') {
        this.status = 'disconnected';
        this.roster = [];
      }
    } else if (this.role === 'host') {
      this.syncActivePeerInfo();
      this.rebuildAndBroadcastRoster();
    }
    this.onStatusChange();
  }

  private bindChannelEvents(link: PeerLink, dc: RTCDataChannel): void {
    dc.onopen = () => {
      if (this.peers.get(link.id) !== link || link.dc !== dc) return;
      this.clearJoinTimeout();
      this.status = 'connected';
      this.error = '';
      if (this.role === 'host' && !this.guestOrder.includes(link.id)) {
        this.guestOrder.push(link.id);
      }
      this.startPing();
      this.send(
        {
          type: 'player_meta',
          name: this.localName,
          styleId: this.localStyle,
          arenaId: 'training_village' as ArenaId,
        },
        link.id,
      );
      if (this.role === 'host') {
        this.syncActivePeerInfo();
        this.rebuildAndBroadcastRoster();
      }
      this.onConnected?.();
      this.onStatusChange();
    };
    dc.onclose = () => {
      if (this.peers.get(link.id) !== link || link.dc !== dc) return;
      this.removePeer(link.id);
    };
    dc.onerror = () => {
      if (this.peers.size <= 1) {
        this.setError('DataChannel error. Check firewall or retry the room code.');
      }
    };
    dc.onmessage = (ev) => {
      if (this.peers.get(link.id) !== link || link.dc !== dc || typeof ev.data !== 'string' || ev.data.length > 64 * 1024) return;
      try {
        const msg = JSON.parse(ev.data) as NetMessage;
        if (msg.type === 'ping') {
          this.send({ type: 'pong', ts: msg.ts }, link.id);
          return;
        }
        if (msg.type === 'pong') {
          link.rttMs = Math.max(0, Math.round(performance.now() - msg.ts));
          if (
            (this.role === 'guest' && link.id === 'host') ||
            (this.role === 'host' && link.id === this.activeChallengerId)
          ) {
            this.rttMs = link.rttMs;
          }
          if (this.role === 'host') this.rebuildAndBroadcastRoster();
          this.onStatusChange();
          return;
        }
        if (msg.type === 'player_meta') {
          link.name = typeof msg.name === 'string' ? msg.name.slice(0,18) || 'Friend' : 'Friend';
          link.styleId = msg.styleId;
          this.syncActivePeerInfo();
          if (this.role === 'host') {
            this.rebuildAndBroadcastRoster();
          }
          this.onStatusChange();
        }
        if (msg.type === 'ready') {
          link.ready = !!msg.ready;
          this.peerReady = link.ready;
          this.onStatusChange();
        }
        if (msg.type === 'roster_sync' && this.role === 'guest' && Array.isArray(msg.members)) {
          this.roster = msg.members.map((m) => ({
            ...m,
            isSelf: m.name === this.localName && m.styleId === this.localStyle && m.role !== 'champion',
          }));
          const selfEntry =
            this.roster.find((m) => m.isSelf) ??
            this.roster.find((m) => m.role === 'challenger');
          this.myGroupRole = selfEntry?.role ?? 'queued';
          const champ = this.roster.find((m) => m.role === 'champion');
          if (champ) {
            this.peerName = champ.name;
            this.peerStyle = champ.styleId;
          }
          this.onStatusChange();
          return;
        }

        if(msg.type==='duel_chat'){
          const snap=this.getDuelChatSnapshot();
          if(snap.available&&this.bout.matches(link.id,msg.boutId)&&this.duelChat.append('opponent',msg.text,performance.now()))this.onStatusChange();
          return;
        }

        // Ignore unscoped legacy start/rematch messages. Only the pinned
        // opponent with the correct bout/round can affect a live match.
        if (msg.type === 'start_match' || msg.type === 'rematch') return;
        if (msg.type === 'bout_prepare' && (this.role !== 'guest' || link.id !== 'host')) return;
        if (msg.type === 'bout_ready' && this.role !== 'host') return;
        if (msg.type === 'state_sync' && this.role !== 'guest') return;
        if ((msg.type === 'combat_action' || msg.type === 'pose') &&
            (!validCombatPacket(msg) || !this.bout.acceptAction(link.id,msg))) return;
        if ((msg.type === 'bout_ready' || msg.type === 'bout_cancel' || msg.type === 'state_sync') &&
            !this.bout.matches(link.id,msg.boutId)) return;

        this.onMessage(msg, link.id);
      } catch {
        // Ignore malformed packets
      }
    };
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      const now = performance.now();
      for (const link of this.peers.values()) {
        if (link.dc?.readyState === 'open') {
          this.send({ type: 'ping', ts: now }, link.id);
        }
      }
    }, 1500);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private clearJoinTimeout(): void {
    if (this.joinTimeoutTimer !== null) {
      window.clearTimeout(this.joinTimeoutTimer);
      this.joinTimeoutTimer = null;
    }
  }

  private closeSignalChannels(): void {
    if (this.bc) {
      try {
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private setError(msg: string): void {
    this.clearJoinTimeout();
    this.status = 'error';
    this.error = msg;
    this.onStatusChange();
  }

  public disconnect(): void {
    this.stopPing();
    this.clearJoinTimeout();
    this.closeSignalChannels();
    this.bout.clear();
    for (const link of this.peers.values()) {
      try {
        link.dc?.close();
        link.pc.close();
      } catch {
        // ignore
      }
    }
    this.peers.clear();
    this.guestOrder = [];
    this.roster = [];
    this.hostWins = 0;
    this.myGroupRole = 'none';
    this.role = 'none';
    this.status = 'idle';
    this.roomCode = '';
    this.offerToken = '';
    this.answerToken = '';
    this.inviteUrl = '';
    this.rttMs = 0;
    this.error = '';
    this.peerReady = false;
    this.onStatusChange();
  }

  public dispose(): void {
    this.disconnect();
  }
}
