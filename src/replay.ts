import type { WeaponId } from './platform/weaponRegistry.ts';
import { FighterAnimState } from './fighterRig.ts';
import { GamePackId } from './platform/gamePack.ts';
import {
  ArenaId,
  DifficultyId,
  FighterStyleId,
  FloatingPopupEvent,
  MatchMode,
} from './types.ts';

export type ReplayCameraAngle =
  | 'director'
  | 'broadcast'
  | 'low_hero'
  | 'orbit'
  | 'shoulder';

export interface ReplayCameraOption {
  id: ReplayCameraAngle;
  label: string;
  short: string;
}

export const REPLAY_CAMERA_OPTIONS: ReplayCameraOption[] = [
  { id: 'director', label: "Director's Cut", short: 'Director' },
  { id: 'broadcast', label: 'Sideline Broadcast', short: 'Broadcast' },
  { id: 'low_hero', label: 'Low-Angle Hero', short: 'Low Hero' },
  { id: 'orbit', label: '360° Ring Orbit', short: 'Orbit' },
  { id: 'shoulder', label: 'Over-Shoulder', short: 'Shoulder' },
];

export type ReplayEventKind =
  | FloatingPopupEvent['kind']
  | 'special'
  | 'ko'
  | 'gong'
  | 'boss_surge';

export interface ReplayEvent {
  kind: ReplayEventKind;
  x: number;
  y: number;
  z: number;
  text: string;
  sub?: string;
  color?: number;
  pan?: number;
  callout?: string;
}

export interface ReplayFighterFrame {
  strikePath?: import('./input/handIntent.ts').StrikePath;
  weaponId?: WeaponId;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  chi: number;
  guard: number;
  anim: FighterAnimState;
  animP: number;
  speed: number;
  /** Fighter-relative movement used for the gait. Older recordings omit it. */
  moveX?: number;
  moveZ?: number;
  rounds: number;
  hitFlash?: boolean;
}

export interface ReplayKeyframe {
  t: number;
  round: number;
  roundTimer: number;
  banner: string;
  combo: number;
  enemyCombo: number;
  camZoom: number;
  shake: number;
  bossPhase2?: boolean;
  p1: ReplayFighterFrame;
  p2: ReplayFighterFrame;
  events?: ReplayEvent[];
}

export interface SavedReplay {
  id: string;
  createdAt: number;
  arenaId: ArenaId;
  mode: MatchMode;
  difficulty: DifficultyId;
  styleId: FighterStyleId;
  gamePack: GamePackId;
  playerName: string;
  playerGi: number;
  playerWrap: number;
  opponentName: string;
  victory: boolean;
  playerRounds: number;
  enemyRounds: number;
  roundsPlayed: number;
  score: number;
  bestCombo: number;
  hitsLanded: number;
  hitsBlocked: number;
  parries: number;
  durationSec: number;
  highlightRating: number;
  starred: boolean;
  keyframes: ReplayKeyframe[];
}

export interface ReplaySummary {
  id: string;
  createdAt: number;
  arenaId: ArenaId;
  mode: MatchMode;
  difficulty: DifficultyId;
  styleId: FighterStyleId;
  gamePack: GamePackId;
  playerName: string;
  opponentName: string;
  victory: boolean;
  playerRounds: number;
  enemyRounds: number;
  roundsPlayed: number;
  score: number;
  bestCombo: number;
  hitsLanded: number;
  parries: number;
  durationSec: number;
  highlightRating: number;
  starred: boolean;
  frameCount: number;
}

export function toReplaySummary(r: SavedReplay): ReplaySummary {
  return {
    id: r.id,
    createdAt: r.createdAt,
    arenaId: r.arenaId,
    mode: r.mode,
    difficulty: r.difficulty,
    styleId: r.styleId,
    gamePack: r.gamePack,
    playerName: r.playerName,
    opponentName: r.opponentName,
    victory: r.victory,
    playerRounds: r.playerRounds,
    enemyRounds: r.enemyRounds,
    roundsPlayed: r.roundsPlayed,
    score: r.score,
    bestCombo: r.bestCombo,
    hitsLanded: r.hitsLanded,
    parries: r.parries,
    durationSec: r.durationSec,
    highlightRating: r.highlightRating,
    starred: r.starred,
    frameCount: r.keyframes.length,
  };
}

function roundNum(n: number, decimals = 3): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

export class ReplayRecorder {
  private active = false;
  private elapsed = 0;
  private lastSampleAt = -1;
  private keyframes: ReplayKeyframe[] = [];
  private pendingEvents: ReplayEvent[] = [];
  private peakCombo = 0;
  private parryCount = 0;
  private meta: {
    arenaId: ArenaId;
    mode: MatchMode;
    difficulty: DifficultyId;
    styleId: FighterStyleId;
    gamePack: GamePackId;
    playerName: string;
    playerGi: number;
    playerWrap: number;
    opponentName: string;
  } | null = null;

  public start(meta: {
    arenaId: ArenaId;
    mode: MatchMode;
    difficulty: DifficultyId;
    styleId: FighterStyleId;
    gamePack: GamePackId;
    playerName: string;
    playerGi: number;
    playerWrap: number;
    opponentName: string;
  }): void {
    this.active = true;
    this.elapsed = 0;
    this.lastSampleAt = -1;
    this.keyframes = [];
    this.pendingEvents = [];
    this.peakCombo = 0;
    this.parryCount = 0;
    this.meta = { ...meta };
  }

  public stop(): void {
    this.active = false;
    this.pendingEvents = [];
  }

  public isActive(): boolean {
    return this.active;
  }

  public pushEvent(ev: ReplayEvent): void {
    if (!this.active) return;
    if (ev.kind === 'parry') this.parryCount++;
    this.pendingEvents.push({
      ...ev,
      x: roundNum(ev.x, 2),
      y: roundNum(ev.y, 2),
      z: roundNum(ev.z, 2),
    });
  }

  public recordStep(
    dt: number,
    frame: Omit<ReplayKeyframe, 't' | 'events'>,
    force = false,
  ): void {
    if (!this.active) return;
    this.elapsed += dt;
    if (frame.combo > this.peakCombo) this.peakCombo = frame.combo;

    const hasEvents = this.pendingEvents.length > 0;
    const minInterval = 0.048; // ~21 fps keyframe cadence
    if (!force && !hasEvents && this.lastSampleAt >= 0 && this.elapsed - this.lastSampleAt < minInterval) {
      return;
    }

    // Cap single-match recording at ~6000 keyframes (~4.5 minutes) to prevent runaway memory
    if (this.keyframes.length >= 6000) {
      this.pendingEvents = [];
      return;
    }

    this.lastSampleAt = this.elapsed;
    const kf: ReplayKeyframe = {
      t: roundNum(this.elapsed, 3),
      round: frame.round,
      roundTimer: Math.round(frame.roundTimer),
      banner: frame.banner,
      combo: frame.combo,
      enemyCombo: frame.enemyCombo,
      camZoom: roundNum(frame.camZoom, 2),
      shake: roundNum(frame.shake, 3),
      bossPhase2: frame.bossPhase2 || undefined,
      p1: {
        weaponId: frame.p1.weaponId,
        x: roundNum(frame.p1.x, 3),
        z: roundNum(frame.p1.z, 3),
        yaw: roundNum(frame.p1.yaw, 3),
        hp: Math.round(frame.p1.hp),
        maxHp: Math.round(frame.p1.maxHp),
        chi: Math.round(frame.p1.chi),
        guard: Math.round(frame.p1.guard),
        strikePath: frame.p1.strikePath,
        anim: frame.p1.anim,
        animP: roundNum(frame.p1.animP, 3),
        speed: roundNum(frame.p1.speed, 2),
        moveX: frame.p1.moveX === undefined ? undefined : roundNum(frame.p1.moveX, 3),
        moveZ: frame.p1.moveZ === undefined ? undefined : roundNum(frame.p1.moveZ, 3),
        rounds: frame.p1.rounds,
        hitFlash: frame.p1.hitFlash || undefined,
      },
      p2: {
        weaponId: frame.p2.weaponId,
        x: roundNum(frame.p2.x, 3),
        z: roundNum(frame.p2.z, 3),
        yaw: roundNum(frame.p2.yaw, 3),
        hp: Math.round(frame.p2.hp),
        maxHp: Math.round(frame.p2.maxHp),
        chi: Math.round(frame.p2.chi),
        guard: Math.round(frame.p2.guard),
        anim: frame.p2.anim,
        animP: roundNum(frame.p2.animP, 3),
        speed: roundNum(frame.p2.speed, 2),
        moveX: frame.p2.moveX === undefined ? undefined : roundNum(frame.p2.moveX, 3),
        moveZ: frame.p2.moveZ === undefined ? undefined : roundNum(frame.p2.moveZ, 3),
        rounds: frame.p2.rounds,
        hitFlash: frame.p2.hitFlash || undefined,
      },
    };
    if (hasEvents) {
      kf.events = this.pendingEvents.splice(0);
    }
    this.keyframes.push(kf);
  }

  public finalize(result: {
    victory: boolean;
    playerRounds: number;
    enemyRounds: number;
    score: number;
    hitsLanded: number;
    hitsBlocked: number;
    finalP1HpPct: number;
  }): SavedReplay | null {
    if (!this.active || !this.meta || this.keyframes.length < 12) {
      this.stop();
      return null;
    }
    this.active = false;
    const roundsPlayed = Math.max(1, result.playerRounds + result.enemyRounds);
    const isThreeRounder = roundsPlayed >= 3;
    // Highlight rating rewards 3-round thrillers, close finishes, parries, combos, and score
    let rating = Math.round(
      result.score * 0.08 +
        this.peakCombo * 95 +
        this.parryCount * 140 +
        result.hitsLanded * 18 +
        (result.victory ? 250 : 60),
    );
    if (isThreeRounder) rating += 650;
    if (result.victory && result.finalP1HpPct > 0 && result.finalP1HpPct <= 0.25) {
      rating += 320; // Clutch comeback bonus
    }

    const replay: SavedReplay = {
      id: `rep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      arenaId: this.meta.arenaId,
      mode: this.meta.mode,
      difficulty: this.meta.difficulty,
      styleId: this.meta.styleId,
      gamePack: this.meta.gamePack,
      playerName: this.meta.playerName,
      playerGi: this.meta.playerGi,
      playerWrap: this.meta.playerWrap,
      opponentName: this.meta.opponentName,
      victory: result.victory,
      playerRounds: result.playerRounds,
      enemyRounds: result.enemyRounds,
      roundsPlayed,
      score: result.score,
      bestCombo: this.peakCombo,
      hitsLanded: result.hitsLanded,
      hitsBlocked: result.hitsBlocked,
      parries: this.parryCount,
      durationSec: roundNum(this.elapsed, 1),
      highlightRating: rating,
      starred: false,
      keyframes: this.keyframes,
    };
    this.keyframes = [];
    this.pendingEvents = [];
    return replay;
  }
}

const DB_NAME = 'palmstrike_replays_v1';
const STORE_NAME = 'replays';
const LS_FALLBACK_KEY = 'palmstrike_replays_ls_v1';
const MAX_SAVED_REPLAYS = 14;

export class ReplayStore {
  private replays: SavedReplay[] = [];
  private readyPromise: Promise<void> | null = null;
  private db: IDBDatabase | null = null;

  public async init(): Promise<SavedReplay[]> {
    if (!this.readyPromise) {
      this.readyPromise = this.loadFromBackend();
    }
    await this.readyPromise;
    return this.replays;
  }

  private sortReplays(): void {
    this.replays.sort((a, b) => {
      if (a.starred !== b.starred) return a.starred ? -1 : 1;
      if ((a.roundsPlayed >= 3) !== (b.roundsPlayed >= 3)) {
        return a.roundsPlayed >= 3 ? -1 : 1;
      }
      if (b.highlightRating !== a.highlightRating) {
        return b.highlightRating - a.highlightRating;
      }
      return b.createdAt - a.createdAt;
    });
  }

  private async loadFromBackend(): Promise<void> {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      this.loadFromLocalStorage();
      return;
    }
    try {
      this.db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = window.indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const items = await new Promise<SavedReplay[]>((resolve, reject) => {
        const tx = this.db!.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as SavedReplay[]) || []);
        req.onerror = () => reject(req.error);
      });
      this.replays = items.filter((r) => Array.isArray(r.keyframes) && r.keyframes.length > 0);
      this.sortReplays();
    } catch {
      this.db = null;
      this.loadFromLocalStorage();
    }
  }

  private loadFromLocalStorage(): void {
    try {
      const raw = window.localStorage.getItem(LS_FALLBACK_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as SavedReplay[];
      if (Array.isArray(parsed)) {
        this.replays = parsed.filter((r) => Array.isArray(r.keyframes) && r.keyframes.length > 0);
        this.sortReplays();
      }
    } catch {
      this.replays = [];
    }
  }

  private async persistPut(replay: SavedReplay): Promise<void> {
    if (this.db) {
      await new Promise<void>((resolve, reject) => {
        const tx = this.db!.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(replay);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }).catch(() => {});
    } else {
      try {
        window.localStorage.setItem(
          LS_FALLBACK_KEY,
          JSON.stringify(this.replays.slice(0, 4)),
        );
      } catch {
        // Ignore quota limits in fallback mode
      }
    }
  }

  private async persistDelete(id: string): Promise<void> {
    if (this.db) {
      await new Promise<void>((resolve, reject) => {
        const tx = this.db!.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }).catch(() => {});
    } else {
      try {
        window.localStorage.setItem(
          LS_FALLBACK_KEY,
          JSON.stringify(this.replays.slice(0, 4)),
        );
      } catch {
        // Ignore
      }
    }
  }

  public getAll(): SavedReplay[] {
    return this.replays;
  }

  public getSummaries(): ReplaySummary[] {
    return this.replays.map(toReplaySummary);
  }

  public getById(id: string): SavedReplay | null {
    return this.replays.find((r) => r.id === id) ?? null;
  }

  public async save(replay: SavedReplay): Promise<{ saved: boolean; replacedId?: string }> {
    await this.init();
    const existingIdx = this.replays.findIndex((r) => r.id === replay.id);
    if (existingIdx >= 0) {
      this.replays[existingIdx] = replay;
      this.sortReplays();
      await this.persistPut(replay);
      return { saved: true };
    }

    let replacedId: string | undefined;
    if (this.replays.length >= MAX_SAVED_REPLAYS) {
      // Find lowest-ranked unstarred replay
      const unstarred = this.replays.filter((r) => !r.starred);
      if (unstarred.length === 0) {
        return { saved: false };
      }
      const victim = unstarred[unstarred.length - 1];
      if (
        !replay.starred &&
        (replay.roundsPlayed < 3 && victim.roundsPlayed >= 3)
      ) {
        // Keep 3-round epics ahead of 2-round matches when vault is full
        if (replay.highlightRating <= victim.highlightRating) {
          return { saved: false };
        }
      }
      replacedId = victim.id;
      this.replays = this.replays.filter((r) => r.id !== victim.id);
      await this.persistDelete(victim.id);
    }

    this.replays.push(replay);
    this.sortReplays();
    await this.persistPut(replay);
    return { saved: true, replacedId };
  }

  public async toggleStar(id: string): Promise<boolean> {
    await this.init();
    const target = this.replays.find((r) => r.id === id);
    if (!target) return false;
    target.starred = !target.starred;
    this.sortReplays();
    await this.persistPut(target);
    return target.starred;
  }

  public async remove(id: string): Promise<void> {
    await this.init();
    this.replays = this.replays.filter((r) => r.id !== id);
    await this.persistDelete(id);
  }
}

export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/** Recover a direction for recordings made before gait inputs were saved. */
function replayDirection(frame: ReplayFighterFrame, from: ReplayFighterFrame, to: ReplayFighterFrame) {
  if (frame.moveX !== undefined && frame.moveZ !== undefined) {
    return { moveX: frame.moveX, moveZ: frame.moveZ };
  }
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const distance = Math.hypot(dx, dz);
  if (frame.anim !== 'walk' || distance < 0.0001 || distance > 1.4) return { moveX: 0, moveZ: 0 };
  const sin = Math.sin(frame.yaw), cos = Math.cos(frame.yaw);
  const scale = Math.min(1, Math.max(0, frame.speed)) / distance;
  return { moveX: (dz * sin - dx * cos) * scale, moveZ: (dx * sin + dz * cos) * scale };
}

function replayFrameWithDirections(frames: ReplayKeyframe[], index: number): ReplayKeyframe {
  const frame = frames[index];
  const before = index > 0 && frames[index - 1].round === frame.round ? frames[index - 1] : frame;
  const after = index + 1 < frames.length && frames[index + 1].round === frame.round ? frames[index + 1] : frame;
  return { ...frame,
    p1: { ...frame.p1, ...replayDirection(frame.p1, before.p1, after.p1) },
    p2: { ...frame.p2, ...replayDirection(frame.p2, before.p2, after.p2) },
  };
}

export function sampleReplayAt(
  replay: SavedReplay,
  timeSec: number,
): {
  frame: ReplayKeyframe;
  index: number;
} {
  const frames = replay.keyframes;
  if (frames.length === 0) {
    throw new Error('Replay has no keyframes');
  }
  if (frames.length === 1 || timeSec <= frames[0].t) {
    return { frame: replayFrameWithDirections(frames, 0), index: 0 };
  }
  const lastIdx = frames.length - 1;
  if (timeSec >= frames[lastIdx].t) {
    return { frame: replayFrameWithDirections(frames, lastIdx), index: lastIdx };
  }

  // Binary search for bracketing keyframes [lo, lo + 1]
  let lo = 0;
  let hi = lastIdx;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= timeSec) lo = mid;
    else hi = mid;
  }

  const a = frames[lo];
  const b = frames[lo + 1];
  const span = Math.max(0.0001, b.t - a.t);
  const alpha = Math.max(0, Math.min(1, (timeSec - a.t) / span));
  // If a round reset caused a big position teleport (> 1.4m), snap instead of sliding across ring
  const snapP1 = Math.hypot(b.p1.x - a.p1.x, b.p1.z - a.p1.z) > 1.4 || b.round !== a.round;
  const snapP2 = Math.hypot(b.p2.x - a.p2.x, b.p2.z - a.p2.z) > 1.4 || b.round !== a.round;

  const interpFighter = (
    fa: ReplayFighterFrame,
    fb: ReplayFighterFrame,
    snap: boolean,
  ): ReplayFighterFrame => {
    if (snap) {
      const selected = alpha < 0.5 ? fa : fb;
      return { ...selected, ...replayDirection(selected, selected, selected) };
    }
    const sameAnim = fa.anim === fb.anim && fb.animP >= fa.animP;
    const da = replayDirection(fa, fa, fb);
    const db = replayDirection(fb, fa, fb);
    return {
      weaponId: fa.weaponId,
      x: fa.x + (fb.x - fa.x) * alpha,
      z: fa.z + (fb.z - fa.z) * alpha,
      yaw: lerpAngle(fa.yaw, fb.yaw, alpha),
      hp: fa.hp + (fb.hp - fa.hp) * alpha,
      maxHp: fb.maxHp,
      chi: fa.chi + (fb.chi - fa.chi) * alpha,
      guard: fa.guard + (fb.guard - fa.guard) * alpha,
      strikePath: alpha < 0.5 ? fa.strikePath : fb.strikePath,
      anim: alpha < 0.5 ? fa.anim : fb.anim,
      animP: sameAnim
        ? fa.animP + (fb.animP - fa.animP) * alpha
        : alpha < 0.5
          ? fa.animP
          : fb.animP,
      speed: fa.speed + (fb.speed - fa.speed) * alpha,
      moveX: da.moveX + (db.moveX - da.moveX) * alpha,
      moveZ: da.moveZ + (db.moveZ - da.moveZ) * alpha,
      rounds: alpha < 0.5 ? fa.rounds : fb.rounds,
      hitFlash: fa.hitFlash || fb.hitFlash,
    };
  };

  return {
    index: lo,
    frame: {
      t: timeSec,
      round: alpha < 0.5 ? a.round : b.round,
      roundTimer: alpha < 0.5 ? a.roundTimer : b.roundTimer,
      banner: alpha < 0.5 ? a.banner : b.banner,
      combo: alpha < 0.5 ? a.combo : b.combo,
      enemyCombo: alpha < 0.5 ? a.enemyCombo : b.enemyCombo,
      camZoom: a.camZoom + (b.camZoom - a.camZoom) * alpha,
      shake: a.shake + (b.shake - a.shake) * alpha,
      bossPhase2: a.bossPhase2 || b.bossPhase2,
      p1: interpFighter(a.p1, b.p1, snapP1),
      p2: interpFighter(a.p2, b.p2, snapP2),
    },
  };
}
