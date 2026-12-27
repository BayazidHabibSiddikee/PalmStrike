import { GamePackId } from './platform/gamePack.ts';
import type { WeaponId } from './platform/weaponRegistry.ts';
import { FighterStyleId, MoveType } from './types.ts';
import { withVoiceRequestDeadline } from './input/voiceRequestDeadline.ts';
import { localId } from './game/localId.ts';

export type ServerRoomMode = '1v1' | '4v4' | 'royale';
export type TeamSide = 'red' | 'blue' | 'ffa' | 'spectator';

export interface AuthFighterState {
  id: string;
  name: string;
  styleId: FighterStyleId;
  weaponId: WeaponId;
  ready?: boolean;
  team: TeamSide;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  chi: number;
  guard: number;
  stamina?: number;
  exhausted?: boolean;
  move: MoveType;
  moveProgress: number;
  blocking: boolean;
  strongGuard: boolean;
  dodging: boolean;
  hitstun: boolean;
  ko: boolean;
  kills: number;
  deaths: number;
}

export interface AuthCombatEvent {
  id: number;
  kind: 'hit' | 'parry' | 'block' | 'break' | 'ko' | 'slip';
  x: number;
  z: number;
  text: string;
  targetId: string;
  attackerId: string;
}

export interface AuthRoomSummary {
  anonymous?: boolean;
  code: string;
  mode: ServerRoomMode;
  gamePack: GamePackId;
  players: number;
  maxPlayers: number;
  spectators: number;
  phase: 'lobby' | 'fighting' | 'ended';
}

export interface AuthRoomSnapshot {
  anonymous?: boolean;
  countdown?: number;
  connected: boolean;
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error' | 'disconnected';
  error: string;
  roomCode: string;
  mode: ServerRoomMode;
  gamePack: GamePackId;
  phase: 'lobby' | 'fighting' | 'ended';
  selfId: string;
  voiceToken: string;
  hostId: string;
  selfTeam: TeamSide;
  roundTimer: number;
  roundNumber: number;
  roundTransitionTimer: number;
  redScore: number;
  blueScore: number;
  winnerText: string;
  winnerId: string;
  rematchVotes: number;
  rematchRequired: number;
  rematchVoted: boolean;
  maxPlayers: number;
  spectatorCount: number;
  rttMs: number;
  fighters: AuthFighterState[];
  recentEvents: AuthCombatEvent[];
}

export interface AuthoritativeInputPayload {
  moveX: number;
  moveZ: number;
  action: MoveType;
  pressed: boolean;
  blocking: boolean;
  strongGuard: boolean;
}

export interface AuthLeaderboardRow {
  rank: number;
  name: string;
  wins: number;
  losses: number;
  draws: number;
  matches: number;
  kills: number;
  deaths: number;
  winRate: number;
}

function getStablePlayerId(): string {
  const key = 'palmstrike.player-id';
  try {
    const existing = localStorage.getItem(key);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const created = localId();
    localStorage.setItem(key, created);
    return created;
  } catch {
    return localId();
  }
}

const PLAYER_ID = getStablePlayerId();

const ARENA_BASE_URL = (() => {
  const configured =
    (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
      ?.VITE_ARENA_URL ?? (typeof location !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
        ? location.origin : 'https://palmstrike-arena.palmstrike-bhs04.workers.dev');
  if (configured === 'same-origin' && typeof location !== 'undefined') return location.origin;
  let normalized = configured;
  while (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  return normalized;
})();
const ARENA_WS_URL = ARENA_BASE_URL.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:');
const INITIAL_JOIN_TIMEOUT_MS = 10_000;

interface RoomConnectionOptions {
  anonymous?: boolean;
  action: 'create' | 'join';
  roomCode?: string;
  mode: ServerRoomMode;
  gamePack: GamePackId;
  name: string;
  styleId: FighterStyleId;
  spectate?: boolean;
}

/**
 * WebSocket client for the server-authoritative multi-room arena engine.
 * Clients transmit ONLY normalized movement axes and actions; the server
 * simulates movement, collisions, damage, parries, and victory conditions.
 */
export class AuthoritativeRoomClient {
  private ws: WebSocket | null = null;
  private seq = 1;
  private pingTimer: number | null = null;
  private retryTimer: number | null = null;
  private connectTimer: number | null = null;
  private resumeToken = '';
  private reconnectDeadline = 0;
  private retryCount = 0;
  private seenEventIds = new Set<number>();

  private state: AuthRoomSnapshot = {
    connected: false,
    status: 'idle',
    error: '',
    roomCode: '',
    mode: '4v4',
    gamePack: 'hand_combat',
    phase: 'lobby',
    selfId: '',
    voiceToken: '',
    hostId: '',
    selfTeam: 'red',
    roundTimer: 99,
    roundNumber: 1,
    roundTransitionTimer: 0,
    redScore: 0,
    blueScore: 0,
    winnerId: '',
    winnerText: '',
    rematchVotes: 0,
    rematchRequired: 0,
    rematchVoted: false,
    maxPlayers: 8,
    spectatorCount: 0,
    rttMs: 0,
    fighters: [],
    recentEvents: [],
  };

  private readonly onSnapshot: (snap: AuthRoomSnapshot) => void;
  private readonly onEvents?: (events: AuthCombatEvent[]) => void;

  constructor(
    onSnapshot: (snap: AuthRoomSnapshot) => void,
    onEvents?: (events: AuthCombatEvent[]) => void,
  ) {
    this.onSnapshot = onSnapshot;
    this.onEvents = onEvents;
  }

  public getSnapshot(): AuthRoomSnapshot {
    return this.state;
  }

  public get isConnected(): boolean {
    return this.state.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  public async listRooms(): Promise<AuthRoomSummary[]> {
    try {
      const res = await fetch(ARENA_BASE_URL + '/api/rooms');
      if (!res.ok) return [];
      const data = (await res.json()) as { rooms?: AuthRoomSummary[] };
      return Array.isArray(data.rooms) ? data.rooms : [];
    } catch {
      return [];
    }
  }

  public async voiceRequest(
    action: string,
    payload: Record<string, unknown> = {},
    identity?: { roomCode: string; selfId: string; voiceToken: string },
  ): Promise<Record<string, unknown>> {
    const { roomCode, selfId, voiceToken } = identity ?? this.state;
    if ((!identity && !this.isConnected) || !roomCode || !selfId || !voiceToken) {
      throw new Error('Join a server room before using voice chat.');
    }
    return withVoiceRequestDeadline(async signal => {
      const response = await fetch(
        ARENA_BASE_URL + '/api/voice/' + encodeURIComponent(roomCode) + '/' + encodeURIComponent(action),
        {
          method: 'POST',
          signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...payload, playerId: selfId, voiceToken }),
        },
      );
      let data: Record<string, unknown> = {};
      try {
        data = (await response.json()) as Record<string, unknown>;
      } catch {
        throw new Error('The voice service returned an unreadable response.');
      }
      if (!response.ok) {
        throw new Error(
          typeof data.error === 'string' ? data.error : 'Voice chat request failed.',
        );
      }
      return data;
    });
  }

  public async listLeaderboard(limit = 10): Promise<AuthLeaderboardRow[]> {
    try {
      const query = new URLSearchParams({ limit: String(Math.max(1, Math.min(25, limit))) });
      const res = await fetch(ARENA_BASE_URL + '/api/leaderboard?' + query.toString());
      if (!res.ok) return [];
      const data = (await res.json()) as { leaderboard?: AuthLeaderboardRow[] };
      return Array.isArray(data.leaderboard) ? data.leaderboard : [];
    } catch {
      return [];
    }
  }

  private getWsEndpoint(opts: RoomConnectionOptions): string {
    const url = new URL(ARENA_WS_URL + '/ws/arena');
    url.searchParams.set('action', opts.action);
    url.searchParams.set('mode', opts.mode);
    url.searchParams.set('gamePack', opts.gamePack);
    url.searchParams.set('name', opts.name || 'Fighter');
    url.searchParams.set('styleId', opts.styleId);
    if (opts.anonymous) url.searchParams.set('anonymous', '1');
    else url.searchParams.set('playerId', PLAYER_ID);
    if (opts.action === 'join' && opts.roomCode) url.searchParams.set('room', opts.roomCode);
    if (opts.spectate) url.searchParams.set('spectate', '1');
    return url.toString();
  }

  public connectAndJoin(opts: RoomConnectionOptions): void {
    this.disconnect();
    this.state = {
      ...this.state,
      connected: false,
      status: 'connecting',
      error: '',
      mode: opts.mode,
      gamePack: opts.gamePack,
      voiceToken: '',
    };
    this.onSnapshot(this.state);
    this.openSocket(opts);
  }

  private openSocket(opts: RoomConnectionOptions, reconnecting = false): void {
    let awaitingResume = reconnecting;
    let awaitingJoin = true;
    try {
      const ws = reconnecting
        ? new WebSocket(this.getWsEndpoint(opts), ['ps-resume.' + this.resumeToken])
        : new WebSocket(this.getWsEndpoint(opts));
      this.ws = ws;
      this.connectTimer = window.setTimeout(() => {
        if (this.ws !== ws || !awaitingJoin) return;
        if (awaitingResume) {
          ws.close();
          return;
        }
        // An initial create may already have reached the server. Do not
        // automatically repeat it or accept a late response from this socket.
        this.ws = null;
        this.stopPing();
        this.clearReconnectTimers();
        try { ws.close(); } catch { /* The socket may still be connecting. */ }
        this.state = { ...this.state, connected: false, status: 'error',
          error: 'Room join timed out. Check the connection and try again.' };
        this.onSnapshot(this.state);
      }, reconnecting ? Math.min(3000, Math.max(1, this.reconnectDeadline - Date.now())) : INITIAL_JOIN_TIMEOUT_MS);

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.startPing();
      };

      ws.onmessage = (ev) => {
        if (this.ws !== ws) return;
        if (typeof ev.data !== 'string') return;
        try {
          const msg = JSON.parse(ev.data) as Record<string, unknown>;
          if (msg.type === 'duel_video') { this.onVideo?.(msg); return; }
          if (msg.type === 'quick_chat' && typeof msg.text === 'string') {
            if (this.state.phase === 'fighting' && this.state.mode === '1v1') this.onQuickChat?.(msg.text);
            return;
          }
          if (msg.type === 'pong' && typeof msg.ts === 'number') {
            this.state = {
              ...this.state,
              rttMs: Math.max(0, Math.round(performance.now() - msg.ts)),
            };
            this.onSnapshot(this.state);
            return;
          }
          if (msg.type === 'error' && typeof msg.message === 'string') {
            if (awaitingResume) {
              ws.close();
              return;
            }
            if (awaitingJoin) {
              awaitingJoin = false;
              this.ws = null;
              this.stopPing();
              this.clearReconnectTimers();
              try { ws.close(); } catch { /* The server may already have closed it. */ }
            }
            this.state = {
              ...this.state,
              status: 'error',
              error: msg.message,
            };
            this.onSnapshot(this.state);
            return;
          }
          if (msg.type === 'joined') {
            awaitingJoin = false;
            awaitingResume = false;
            this.resumeToken = String(msg.resumeToken ?? '');
            this.reconnectDeadline = 0;
            this.retryCount = 0;
            this.clearReconnectTimers();
            this.state = {
              ...this.state,
              connected: true,
              status: 'connected',
              error: '',
              selfId: String(msg.selfId ?? ''),
              voiceToken: String(msg.voiceToken ?? ''),
              roomCode: String(msg.roomCode ?? ''),
              selfTeam: (msg.team as TeamSide) ?? 'red',
            };
            this.onSnapshot(this.state);
            return;
          }
          if (msg.type === 'room_state') {
            if (awaitingJoin) return;
            const events = Array.isArray(msg.events)
              ? (msg.events as AuthCombatEvent[])
              : [];
            const fresh: AuthCombatEvent[] = [];
            for (const e of events) {
              if (!this.seenEventIds.has(e.id)) {
                this.seenEventIds.add(e.id);
                fresh.push(e);
              }
            }
            if (this.seenEventIds.size > 400) {
              const keep = Array.from(this.seenEventIds).slice(-120);
              this.seenEventIds = new Set(keep);
            }

            const fighters = Array.isArray(msg.fighters)
              ? (msg.fighters as AuthFighterState[])
              : [];
            const selfFighter = fighters.find((f) => f.id === this.state.selfId);

            this.state = {
              ...this.state,
              connected: true,
              status: 'connected',
              error: '',
              roomCode: String(msg.roomCode ?? this.state.roomCode),
              mode: (msg.mode as ServerRoomMode) ?? this.state.mode,
              gamePack: (msg.gamePack as GamePackId) ?? this.state.gamePack,
              phase: (msg.phase as 'lobby' | 'fighting' | 'ended') ?? 'lobby',
              anonymous: msg.anonymous === true,
              countdown: typeof msg.countdown === 'number' ? msg.countdown : 0,
              hostId: String(msg.hostId ?? ''),
              selfTeam: selfFighter?.team ?? this.state.selfTeam,
              roundTimer: typeof msg.roundTimer === 'number' ? msg.roundTimer : 99,
              roundNumber: typeof msg.roundNumber === 'number' ? msg.roundNumber : 1,
              roundTransitionTimer:
                typeof msg.roundTransitionTimer === 'number' ? msg.roundTransitionTimer : 0,
              redScore: typeof msg.redScore === 'number' ? msg.redScore : 0,
              blueScore: typeof msg.blueScore === 'number' ? msg.blueScore : 0,
              winnerId: typeof msg.winnerId === 'string' ? msg.winnerId : '',
              winnerText: String(msg.winnerText ?? ''),
              rematchVotes: typeof msg.rematchVotes === 'number' ? msg.rematchVotes : 0,
              rematchRequired: typeof msg.rematchRequired === 'number' ? msg.rematchRequired : 0,
              rematchVoted: Array.isArray(msg.rematchVoterIds) && msg.rematchVoterIds.includes(this.state.selfId),
              maxPlayers: typeof msg.maxPlayers === 'number' ? msg.maxPlayers : 8,
              spectatorCount:
                typeof msg.spectatorCount === 'number' ? msg.spectatorCount : 0,
              fighters,
              recentEvents: fresh,
            };
            this.onSnapshot(this.state);
            if (fresh.length > 0) this.onEvents?.(fresh);
          }
        } catch {
          // ignore malformed server frame
        }
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        if (awaitingResume || (this.resumeToken && this.state.phase === 'fighting')) return;
        this.state = {
          ...this.state,
          connected: false,
          status: 'error',
          error: 'Authoritative room server unreachable.',
        };
        this.onSnapshot(this.state);
      };

      ws.onclose = event => {
        if (this.ws !== ws) return;
        this.stopPing();
        this.clearReconnectTimers();
        if (this.resumeToken && (awaitingResume || (this.state.phase === 'fighting' && (event.code === 1006 || event.code === 1011)))) {
          if (!this.reconnectDeadline) this.reconnectDeadline = Date.now() + 12000;
          this.scheduleReconnect(opts);
          return;
        }
        if (this.state.status !== 'idle') {
          this.state = {
            ...this.state,
            connected: false,
            voiceToken: '',
            status: this.state.status === 'error' ? 'error' : 'disconnected',
            error: awaitingJoin && !this.state.error ? 'Room connection closed before joining. Try again.' : this.state.error,
          };
          this.onSnapshot(this.state);
        }
      };
    } catch {
      if (reconnecting) {
        this.scheduleReconnect(opts);
        return;
      }
      this.state = {
        ...this.state,
        connected: false,
        status: 'error',
        error: 'Failed to open WebSocket connection.',
      };
      this.onSnapshot(this.state);
    }
  }

  private clearReconnectTimers(): void {
    if (this.retryTimer !== null) window.clearTimeout(this.retryTimer);
    if (this.connectTimer !== null) window.clearTimeout(this.connectTimer);
    this.retryTimer = null;
    this.connectTimer = null;
  }

  private scheduleReconnect(opts: RoomConnectionOptions): void {
    if (Date.now() >= this.reconnectDeadline) {
      this.resumeToken = '';
      this.state = { ...this.state, connected: false, status: 'disconnected', error: 'Reconnect window expired.' };
      this.onSnapshot(this.state);
      return;
    }
    this.state = { ...this.state, connected: false, voiceToken: '', status: 'reconnecting', error: '' };
    this.onSnapshot(this.state);
    const delay = Math.min(2000, 400 * 2 ** this.retryCount++);
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      if (Date.now() >= this.reconnectDeadline) this.scheduleReconnect(opts);
      else this.openSocket({ ...opts, action: 'join', roomCode: this.state.roomCode, spectate: false }, true);
    }, Math.min(delay, this.reconnectDeadline - Date.now()));
  }

  public onVideo?: (msg: Record<string, unknown>) => void;
  public sendVideo(msg: Record<string, unknown>): void {
    if (!this.isConnected || !this.ws || (msg.data && this.ws.bufferedAmount > 32000)) return;
    this.ws.send(JSON.stringify({...msg, type:'duel_video'}));
  }
  public onQuickChat?: (text: string) => void;
  public quickChat(text: string): void {
    if (this.isConnected && this.state.phase === 'fighting' && this.state.mode === '1v1' && this.state.selfTeam !== 'spectator')
      this.ws!.send(JSON.stringify({ type: 'quick_chat', text }));
  }

  public setReady(ready: boolean): void {
    if (!this.isConnected || this.state.phase !== 'lobby' || this.state.selfTeam === 'spectator') return;
    this.ws!.send(JSON.stringify({ type: 'ready', ready }));
  }

  public startRoomMatch(): void {
    if (!this.isConnected) return;
    this.ws!.send(JSON.stringify({ type: 'start_match' }));
  }

  public requestRoomRematch(): void {
    if (!this.isConnected || this.state.phase !== 'ended' || this.state.rematchVoted) return;
    this.ws!.send(JSON.stringify({ type: 'rematch' }));
  }

  public updateRoomSettings(mode: ServerRoomMode, gamePack: GamePackId): void {
    if (!this.isConnected) return;
    this.ws!.send(JSON.stringify({ type: 'room_config', mode, gamePack }));
  }

  public switchTeam(team: TeamSide): void {
    if (!this.isConnected) return;
    this.ws!.send(JSON.stringify({ type: 'switch_team', team }));
  }

  public selectWeapon(weaponId: WeaponId): void {
    if (!this.isConnected || this.state.phase !== 'lobby' || this.state.gamePack !== 'sword_duel') return;
    this.ws!.send(JSON.stringify({ type: 'select_weapon', weaponId }));
  }

  public sendInput(payload: AuthoritativeInputPayload): void {
    if (!this.isConnected) return;
    this.ws!.send(
      JSON.stringify({
        type: 'input',
        seq: this.seq++,
        moveX: Number(payload.moveX.toFixed(3)),
        moveZ: Number(payload.moveZ.toFixed(3)),
        action: payload.action,
        pressed: payload.pressed,
        blocking: payload.blocking,
        strongGuard: payload.strongGuard,
      }),
    );
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
      }
    }, 1500);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public disconnect(): void {
    this.stopPing();
    this.clearReconnectTimers();
    this.resumeToken = '';
    this.reconnectDeadline = 0;
    this.retryCount = 0;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.seenEventIds.clear();
    this.state = {
      ...this.state,
      connected: false,
      status: 'idle',
      phase: 'lobby',
      selfId: '',
      hostId: '',
      rematchVotes: 0,
      rematchVoted: false,
      rematchRequired: 0,
      roomCode: '',
      voiceToken: '',
      fighters: [],
      recentEvents: [],
      winnerId: '',
      winnerText: '',
      error: '',
    };
    this.onSnapshot(this.state);
  }

  public dispose(): void {
    this.disconnect();
  }
}
