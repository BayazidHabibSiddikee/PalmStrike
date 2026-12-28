import type { VrmSlot } from '../vrmStore.ts';

/** Per-slot ownership: an older async load can never replace a newer choice. */
export class AvatarSelection {
  private generation: Record<VrmSlot, number> = { p1: 0, p2: 0 };
  private pending: Partial<Record<VrmSlot, number>> = {};

  begin(slot: VrmSlot): number {
    const token = ++this.generation[slot];
    this.pending[slot] = token;
    return token;
  }
  current(slot: VrmSlot, token: number): boolean {
    return this.generation[slot] === token && this.pending[slot] === token;
  }
  busy(slot: VrmSlot): boolean { return this.pending[slot] !== undefined; }
  finish(slot: VrmSlot, token: number): void {
    if (this.current(slot, token)) delete this.pending[slot];
  }
  invalidate(slot: VrmSlot): void {
    this.generation[slot]++;
    delete this.pending[slot];
  }
  invalidateAll(): void { this.invalidate('p1'); this.invalidate('p2'); }
}

/** Transfer exactly one existing avatar between local rival and remote duel rig.
 * Never clone, re-fetch or dispose it during the transfer. */
export interface AvatarHost<T> {
  detachVrm(disposeAvatar?: boolean): T | null;
  attachVrm(avatar: T): void;
}
export class DuelAvatarBorrow<T> {
  private borrowed: { owner: AvatarHost<T>; target: AvatarHost<T>; avatar: T } | null = null;
  get target(): AvatarHost<T> | null { return this.borrowed?.target ?? null; }
  transfer(owner: AvatarHost<T>, target: AvatarHost<T>, expected: T): boolean {
    if (this.borrowed?.target === target && this.borrowed.avatar === expected) return true;
    this.release();
    if (owner === target) return false;
    const occupied = target.detachVrm(false);
    if (occupied) { target.attachVrm(occupied); return false; }
    const avatar = owner.detachVrm(false);
    if (!avatar) return false;
    if (avatar !== expected) { owner.attachVrm(avatar); return false; }
    try { target.attachVrm(avatar); }
    catch { owner.attachVrm(avatar); return false; }
    this.borrowed = { owner, target, avatar };
    return true;
  }
  release(): void {
    const b = this.borrowed;
    if (!b) return;
    this.borrowed = null;
    const moving = b.target.detachVrm(false);
    // An unrelated replacement must never be discarded or mistaken for our avatar.
    if (moving && moving !== b.avatar) b.target.attachVrm(moving);
    if (moving === b.avatar) b.owner.attachVrm(b.avatar);
  }
}
