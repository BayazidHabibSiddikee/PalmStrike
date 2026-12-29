import { ASSET_REHEARSAL } from './releaseProfile.ts';
import { ArenaId, MoveType } from '../types.ts';
import type { GamePackId } from '../platform/gamePack.ts';

export type BoutPhase = 'waiting' | 'countdown' | 'fighting' | 'round_end' | 'paused' | 'ended';
export interface BoutPrepare { type: 'bout_prepare'; boutId: string; arenaId: ArenaId; gamePack: GamePackId }
export interface BoutReady { type: 'bout_ready'; boutId: string }
export interface BoutCancel { type: 'bout_cancel'; boutId: string }
export type BoutControl = BoutPrepare | BoutReady | BoutCancel;
export interface BoutStamp { boutId: string; roundNumber: number }
export interface BoutClock extends BoutStamp { roundPhase: BoutPhase; countdown: number; syncSequence: number }
const PACKS = new Set(['hand_combat','sword_duel','wrestling_brawl','sorcery_clash']);
const ARENAS = new Set<string>(Object.values(ArenaId));
const PHASES = new Set<BoutPhase>(['waiting','countdown','fighting','round_end','paused','ended']);
export const DIRECT_P2P_BETA = !ASSET_REHEARSAL && (import.meta as ImportMeta & {env?: Record<string,string|undefined>}).env?.VITE_DIRECT_P2P_BETA === '1';

function validId(id: unknown): id is string { return typeof id === 'string' && /^[a-f0-9]{32}$/.test(id); }
export function validPrepare(msg: BoutPrepare): boolean {
  return validId(msg.boutId) && ARENAS.has(msg.arenaId) && PACKS.has(msg.gamePack);
}
function finiteVector(vec: unknown): vec is [number,number,number] {
  return Array.isArray(vec) && vec.length === 3 && vec.every(value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 20);
}
export function validCombatPacket(msg: {type: string; position?: unknown; rotation?: unknown; action?: unknown; sequence?: unknown}): boolean {
  if (!finiteVector(msg.position) || typeof msg.rotation !== 'number' || !Number.isFinite(msg.rotation)) return false;
  if (msg.type === 'pose') return true;
  return msg.type === 'combat_action' && Object.values(MoveType).includes(msg.action as MoveType) &&
    msg.action !== MoveType.NONE && Number.isSafeInteger(msg.sequence) && (msg.sequence as number) > 0;
}

/** One active peer, one bout id, host-owned round clock. No camera or transport APIs. */
export class PeerBout {
  public role: 'host' | 'guest' | null = null;
  public peerId = '';
  public offer: BoutPrepare | null = null;
  public phase: BoutPhase = 'waiting';
  public ready = false;
  public roundNumber = 1;
  public countdown = 0;
  private syncSequence = 0;
  private actionSequence = 0;

  get id(): string { return this.offer?.boutId ?? ''; }
  get canFight(): boolean { return !!this.offer && this.ready && this.phase === 'fighting'; }
  get pendingGuestReady(): boolean { return this.role === 'guest' && !!this.offer && !this.ready; }

  beginHost(peerId: string, arenaId: ArenaId, gamePack: GamePackId, id?: string): BoutPrepare {
    const boutId = id ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join('');
    const offer: BoutPrepare = {type:'bout_prepare',boutId,arenaId,gamePack};
    if (!peerId || !validPrepare(offer)) throw Error('Invalid bout preparation');
    this.clear(); this.role = 'host'; this.peerId = peerId; this.offer = offer;
    return offer;
  }
  acceptOffer(peerId: string, msg: BoutPrepare): boolean {
    if (!peerId || !validPrepare(msg) || this.id === msg.boutId ||
      (this.offer && this.phase !== 'ended')) return false;
    this.clear(); this.role = 'guest'; this.peerId = peerId; this.offer = {...msg};
    return true;
  }
  guestReady(): BoutReady | null {
    if (!this.pendingGuestReady) return null;
    this.ready = true;
    return {type:'bout_ready',boutId:this.id};
  }
  acceptReady(peerId: string, msg: BoutReady): boolean {
    if (this.role !== 'host' || this.ready || this.phase !== 'waiting' ||
      !this.matches(peerId,msg.boutId)) return false;
    this.ready = true;
    return true;
  }
  matches(peerId: string, id: unknown): boolean {
    return !!this.offer && this.peerId === peerId && this.id === id;
  }
  setHostClock(round: number, phase: BoutPhase, countdown = 0): BoutClock | null {
    if (this.role !== 'host' || !this.offer || !this.ready || this.phase === 'ended' ||
      !Number.isSafeInteger(round) || round < this.roundNumber || round > this.roundNumber + 1 ||
      round > 99 || !PHASES.has(phase) || !Number.isFinite(countdown) || countdown < 0 || countdown > 3) return null;
    if (round !== this.roundNumber) this.actionSequence = 0;
    this.roundNumber=round; this.phase=phase; this.countdown=countdown;
    return {boutId:this.id, roundNumber:round, roundPhase:phase,countdown,syncSequence:++this.syncSequence};
  }
  acceptClock(peerId: string, clock: BoutClock): boolean {
    if (this.role !== 'guest' || !this.ready || this.phase === 'ended' || !this.matches(peerId,clock.boutId) ||
      !Number.isSafeInteger(clock.syncSequence) || clock.syncSequence <= this.syncSequence ||
      !Number.isSafeInteger(clock.roundNumber) || clock.roundNumber < this.roundNumber ||
      clock.roundNumber > this.roundNumber + 1 || clock.roundNumber > 99 ||
      !PHASES.has(clock.roundPhase) || !Number.isFinite(clock.countdown) || clock.countdown < 0 || clock.countdown > 3 ||
      (clock.roundPhase === 'fighting' && clock.countdown !== 0)) return false;
    if (clock.roundNumber !== this.roundNumber) this.actionSequence=0;
    this.syncSequence=clock.syncSequence; this.roundNumber=clock.roundNumber;
    this.phase=clock.roundPhase; this.countdown=clock.countdown;
    return true;
  }
  stamp(): BoutStamp | null {
    return this.canFight ? {boutId:this.id,roundNumber:this.roundNumber} : null;
  }
  acceptAction(peerId: string, stamp: Partial<BoutStamp> & {sequence?:number}): boolean {
    if (!this.canFight || !this.matches(peerId,stamp.boutId) || stamp.roundNumber !== this.roundNumber) return false;
    if (stamp.sequence !== undefined) {
      if (!Number.isSafeInteger(stamp.sequence) || stamp.sequence <= this.actionSequence) return false;
      this.actionSequence=stamp.sequence;
    }
    return true;
  }
  clear(): void {
    this.role=null;this.peerId='';this.offer=null;this.phase='waiting';this.ready=false;
    this.roundNumber=1;this.countdown=0;this.syncSequence=0;this.actionSequence=0;
  }
}
