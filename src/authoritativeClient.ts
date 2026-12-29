import { ASSET_REHEARSAL } from './game/releaseProfile.ts';
import type {VoiceRequestScope} from './voiceChat.ts';
import { GamePackId } from './platform/gamePack.ts';
import { parseServerSpells, isSpellMove, type SpellMove, type ServerSpellView } from './game/spellArt.ts';
import { ArenaId, FighterStyleId, MoveType } from './types.ts';
import { FIGHT_ARENAS } from './constants.ts';

export type ServerRoomMode = '1v1' | '4v4' | 'royale';
export type TeamSide = 'red' | 'blue' | 'ffa' | 'spectator';

export interface AuthFighterState {
  id: string;
  name: string;
  styleId: FighterStyleId;
  team: TeamSide;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  chi: number;
  chiReserve?:boolean;
  guard: number;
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
  spell?: SpellMove;
}

export interface AuthRoomSummary {
  code: string;
  mode: ServerRoomMode;
  gamePack: GamePackId;
  players: number;
  maxPlayers: number;
  spectators: number;
  phase: 'lobby' | 'fighting' | 'ended';
}

export interface AuthRoomSnapshot {
  connected: boolean;
  anonymous?: boolean;
  status: 'idle' | 'connecting' | 'connected' | 'error' | 'disconnected';
  error: string;
  roomCode: string;
  matchId: string;
  arenaId: ArenaId | null; // null for servers predating authoritative map assignment
  mode: ServerRoomMode;
  gamePack: GamePackId;
  phase: 'lobby' | 'fighting' | 'ended';
  selfId: string;
  voiceToken: string;
  voiceLifecycleVersion: number;
  hostId: string;
  selfTeam: TeamSide;
  roundTimer: number;
  roundNumber: number;
  roundTransitionTimer: number;
  roundCountdown: number;
  redScore: number;
  blueScore: number;
  winnerText: string;
  notice: string;
  maxPlayers: number;
  spectatorCount: number;
  rttMs: number;
  fighters: AuthFighterState[];
  recentEvents: AuthCombatEvent[];
  spells: ServerSpellView[];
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

function createPlayerId(): string {
  // randomUUID is secure-context-only; getRandomValues is available on ordinary
  // HTTP too. This ID is a public game identifier, not an auth credential.
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
function getStablePlayerId(): string {
  const key = 'palmstrike.player-id';
  try {
    const existing = localStorage.getItem(key);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
    const created = createPlayerId();
    localStorage.setItem(key, created);
    return created;
  } catch {
    return createPlayerId();
  }
}

const PLAYER_ID = getStablePlayerId();

const ARENA_BASE_URL = (() => {
  if(ASSET_REHEARSAL)return typeof globalThis.location !== 'undefined' ? globalThis.location.origin : 'http://127.0.0.1:3000';
  const configured =
    (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
      ?.VITE_ARENA_URL ?? 'https://palmstrike-arena.palmstrike-bhs04.workers.dev';
  let normalized = configured === 'same-origin' ? globalThis.location.origin : configured;
  while (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  return normalized;
})();

/**
 * WebSocket client for the server-authoritative multi-room arena engine.
 * Clients transmit ONLY normalized movement axes and actions; the server
 * simulates movement, collisions, damage, parries, and victory conditions.
 */
export class AuthoritativeRoomClient {
  private ws: WebSocket | null = null;
  private seq = 1;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private seenEventIds = new Set<number>();

  private state: AuthRoomSnapshot = {
    connected: false,
    status: 'idle',
    error: '',
    roomCode: '',
    matchId: '',
    arenaId: null,
    mode: '4v4',
    gamePack: 'hand_combat',
    phase: 'lobby',
    selfId: '',
    voiceToken: '',
    voiceLifecycleVersion: 0,
    hostId: '',
    selfTeam: 'red',
    roundTimer: 99,
    roundNumber: 1,
    roundTransitionTimer: 0,
    roundCountdown: 0,
    redScore: 0,
    blueScore: 0,
    winnerText: '',
    notice: '',
    maxPlayers: 8,
    spectatorCount: 0,
    rttMs: 0,
    fighters: [],
    recentEvents: [],
    spells: [],
  };

  private readonly onSnapshot: (snap: AuthRoomSnapshot) => void;
  private readonly onEvents?: (events: AuthCombatEvent[]) => void;

  constructor(
    onSnapshot: (snap: AuthRoomSnapshot) => void,
    onEvents?: (events: AuthCombatEvent[]) => void,
    private readonly baseUrl = ARENA_BASE_URL,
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
      const res = await fetch(this.baseUrl + '/api/rooms');
      if (!res.ok) return [];
      const data = (await res.json()) as { rooms?: AuthRoomSummary[] };
      return Array.isArray(data.rooms) ? data.rooms : [];
    } catch {
      return [];
    }
  }

  public async voiceRequest(
    scope: VoiceRequestScope,
    action: string,
    payload: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const {roomCode,selfId,voiceToken,matchId,attemptId}=scope;
    if(!roomCode||!selfId||!voiceToken||!matchId||!Number.isSafeInteger(attemptId)||attemptId<1)
      throw new Error('Voice connection identity is missing.');
    const current=this.state;
    if(action!=='leave'&&(!this.isConnected||current.voiceLifecycleVersion!==2||current.phase!=='fighting'||
      current.roomCode!==roomCode||current.selfId!==selfId||current.voiceToken!==voiceToken||current.matchId!==matchId)){
      throw new Error('The voice match has changed.');
    }
    // Leave is bound to the captured old identity even after WebSocket disconnect.
    const controller=new AbortController();
    const abort=()=>controller.abort();
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted)abort();
    const timer=setTimeout(abort,30000);
    let response:Response;
    try {
      response=await fetch(this.baseUrl+'/api/voice/'+encodeURIComponent(roomCode)+'/'+encodeURIComponent(action),{
        method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({...payload,playerId:selfId,voiceToken,matchId,attemptId}),
        signal:controller.signal,keepalive:action==='leave',
      });
    } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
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
  }

  public async listLeaderboard(limit = 10): Promise<AuthLeaderboardRow[]> {
    try {
      const query = new URLSearchParams({ limit: String(Math.max(1, Math.min(25, limit))) });
      const res = await fetch(this.baseUrl + '/api/leaderboard?' + query.toString());
      if (!res.ok) return [];
      const data = (await res.json()) as { leaderboard?: AuthLeaderboardRow[] };
      return Array.isArray(data.leaderboard) ? data.leaderboard : [];
    } catch {
      return [];
    }
  }

  private getWsEndpoint(opts: {
    action: 'create' | 'join' | 'random';
    roomCode?: string;
    mode: ServerRoomMode;
    gamePack: GamePackId;
    name: string;
    styleId: FighterStyleId;
    spectate?: boolean;
  }): string {
    const url = new URL(this.baseUrl.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:') + '/ws/arena');
    url.searchParams.set('action', opts.action);
    url.searchParams.set('mode', opts.mode);
    url.searchParams.set('gamePack', opts.gamePack);
    if (opts.action !== 'random') {
      url.searchParams.set('name', opts.name || 'Fighter');
      url.searchParams.set('playerId', PLAYER_ID);
    }
    url.searchParams.set('styleId', opts.styleId);
    if (opts.action === 'join' && opts.roomCode) url.searchParams.set('room', opts.roomCode);
    if (opts.spectate) url.searchParams.set('spectate', '1');
    return url.toString();
  }

  public connectAndJoin(opts: {
    action: 'create' | 'join' | 'random';
    roomCode?: string;
    mode: ServerRoomMode;
    gamePack: GamePackId;
    name: string;
    styleId: FighterStyleId;
    spectate?: boolean;
  }): void {
    this.disconnect();
    this.state = {
      ...this.state,
      connected: false,
      status: 'connecting',
      anonymous: opts.action === 'random',
      error: '',
      mode: opts.mode,
      gamePack: opts.gamePack,
      voiceToken: '',
    };
    this.onSnapshot(this.state);

    try {
      const ws = new WebSocket(this.getWsEndpoint(opts));
      this.ws = ws;
      if(opts.action==='random') this.searchTimer=setTimeout(()=>{
        if(this.ws!==ws || this.state.phase!=='lobby')return;
        this.disconnect();
        this.state={...this.state,anonymous:true,status:'error',error:'No opponent found. Try again.'};
        this.onSnapshot(this.state);
      },45000);

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.startPing();
      };

      ws.onmessage = (ev) => {
        if (this.ws !== ws) return;
        if (typeof ev.data !== 'string') return;
        try {
          const msg = JSON.parse(ev.data) as Record<string, unknown>;
          if (msg.type === 'pong' && typeof msg.ts === 'number') {
            this.state = {
              ...this.state,
              rttMs: Math.max(0, Math.round(performance.now() - msg.ts)),
            };
            this.onSnapshot(this.state);
            return;
          }
          if (msg.type === 'error' && typeof msg.message === 'string') {
            this.state = {
              ...this.state,
              status: 'error',
              error: msg.message,
            };
            this.onSnapshot(this.state);
            return;
          }
          if (msg.type === 'joined') {
            this.state = {
              ...this.state,
              connected: true,
              status: 'connected',
              error: '',
              selfId: String(msg.selfId ?? ''),
              voiceToken: String(msg.voiceToken ?? ''),
              roomCode: String(msg.roomCode ?? ''),
              arenaId: null,
              selfTeam: (msg.team as TeamSide) ?? 'red',
            };
            this.onSnapshot(this.state);
            return;
          }
          if (msg.type === 'room_state') {
            const events = Array.isArray(msg.events)
              ? (msg.events as AuthCombatEvent[]).slice(0,24)
                  .filter(e=>e && Number.isSafeInteger(e.id) && Number.isFinite(e.x) && Number.isFinite(e.z) &&
                    ['hit','parry','block','break','ko','slip'].includes(e.kind) && typeof e.text==='string')
                  .map(e=>({...e,spell:isSpellMove(e.spell)?e.spell:undefined}))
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
              matchId: typeof msg.matchId === 'string' && msg.matchId.length <= 64 ? msg.matchId : '',
              arenaId: FIGHT_ARENAS.includes(msg.arenaId as ArenaId) ? msg.arenaId as ArenaId : null,
              anonymous: msg.anonymous === true || opts.action === 'random',
              voiceLifecycleVersion: msg.voiceLifecycleVersion===2?2:0,
              mode: (msg.mode as ServerRoomMode) ?? this.state.mode,
              gamePack: (msg.gamePack as GamePackId) ?? this.state.gamePack,
              phase: (msg.phase as 'lobby' | 'fighting' | 'ended') ?? 'lobby',
              hostId: String(msg.hostId ?? ''),
              selfTeam: selfFighter?.team ?? this.state.selfTeam,
              roundTimer: typeof msg.roundTimer === 'number' ? msg.roundTimer : 99,
              roundNumber: typeof msg.roundNumber === 'number' ? msg.roundNumber : 1,
              roundTransitionTimer:
                typeof msg.roundTransitionTimer === 'number' ? msg.roundTransitionTimer : 0,
              roundCountdown: typeof msg.roundCountdown === 'number' && Number.isFinite(msg.roundCountdown) ? Math.max(0, Math.min(3, msg.roundCountdown)) : 0,
              redScore: typeof msg.redScore === 'number' ? msg.redScore : 0,
              blueScore: typeof msg.blueScore === 'number' ? msg.blueScore : 0,
              winnerText: String(msg.winnerText ?? ''),
              notice: typeof msg.notice==='string'?msg.notice.slice(0,180):'',
              maxPlayers: typeof msg.maxPlayers === 'number' ? msg.maxPlayers : 8,
              spectatorCount:
                typeof msg.spectatorCount === 'number' ? msg.spectatorCount : 0,
              fighters,
              recentEvents: fresh,
              spells: parseServerSpells(msg.spells),
            };
            if(this.state.phase==='fighting'&&this.searchTimer!==null){clearTimeout(this.searchTimer);this.searchTimer=null;}
            this.onSnapshot(this.state);
            if (fresh.length > 0) this.onEvents?.(fresh);
          }
        } catch {
          // ignore malformed server frame
        }
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        this.state = {
          ...this.state,
          connected: false,
          status: 'error',
          error: 'Authoritative room server unreachable.',
        };
        this.onSnapshot(this.state);
      };

      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.stopPing();
        if (this.state.status !== 'idle' && this.state.status !== 'error') {
          this.state = {
            ...this.state,
            connected: false,
            status: 'disconnected',
            error: 'Connection lost. Rejoin the room to play again.',
          };
          this.onSnapshot(this.state);
        }
      };
    } catch {
      this.state = {
        ...this.state,
        connected: false,
        status: 'error',
        error: 'Failed to open WebSocket connection.',
      };
      this.onSnapshot(this.state);
    }
  }

  public startRoomMatch(): void {
    if (!this.isConnected) return;
    this.ws!.send(JSON.stringify({ type: 'start_match', matchId: this.state.matchId }));
  }

  public reopenLobby(): void {
    if(!this.isConnected||this.state.phase!=='ended'||this.state.selfId!==this.state.hostId)return;
    this.ws!.send(JSON.stringify({type:'reopen_lobby',matchId:this.state.matchId}));
  }

  public updateRoomSettings(mode: ServerRoomMode, gamePack: GamePackId): void {
    if (!this.isConnected) return;
    this.ws!.send(JSON.stringify({ type: 'room_config', mode, gamePack }));
  }

  public switchTeam(team: TeamSide): void {
    if (!this.isConnected) return;
    this.ws!.send(JSON.stringify({ type: 'switch_team', team }));
  }

  public sendInput(payload: AuthoritativeInputPayload): void {
    if (!this.isConnected) return;
    // Do not queue an unlimited backlog of old camera controls on a stalled
    // WebSocket. The server's held-input lease handles missing updates.
    if (this.ws!.bufferedAmount >= 8192) return;
    this.ws!.send(
      JSON.stringify({
        type: 'input',
        seq: this.seq++,
        ...(this.state.matchId ? { matchId: this.state.matchId, roundNumber: this.state.roundNumber } : {}),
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
    this.pingTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
      }
    }, 1500);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public disconnect(): void {
    if(this.searchTimer!==null){clearTimeout(this.searchTimer);this.searchTimer=null;}
    this.stopPing();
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
      anonymous: false,
      roomCode: '',
      matchId: '',
      arenaId: null,
      roundNumber: 1,
      phase: 'lobby',
      roundCountdown: 0,
      roundTransitionTimer: 0,
      voiceToken: '',
      voiceLifecycleVersion: 0,
      fighters: [],
      recentEvents: [],
      spells: [],
      winnerText: '',
      notice: '',
      error: '',
    };
    this.onSnapshot(this.state);
  }

  public dispose(): void {
    this.disconnect();
  }
}
